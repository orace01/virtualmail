import "server-only";
import { and, asc, count, eq, gt, sql } from "drizzle-orm";
import { ownerKey, type Owner } from "@/lib/auth/session";
import { ABUSE_LIMITS } from "@/lib/config/plans";
import type { Database } from "@/lib/db/client";
import { domains, inboxes, usedAddresses, type Domain, type Inbox } from "@/lib/db/schema";
import { randomReadable, sha256Hex } from "@/lib/security/crypto";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { computeInboxExpiry, type ActivePlan } from "./plan";

export type CreateInboxError =
  | "domain_not_found"
  | "domain_not_allowed"
  | "custom_not_allowed"
  | "invalid_local_part"
  | "reserved_local_part"
  | "address_unavailable"
  | "too_many_active"
  | "rate_limited"
  | "no_domain_available";

export const CREATE_INBOX_ERRORS: Record<CreateInboxError, { status: number; message: string }> = {
  domain_not_found: { status: 404, message: "Domaine inconnu ou inactif." },
  domain_not_allowed: { status: 403, message: "Ce domaine est réservé aux offres payantes." },
  custom_not_allowed: { status: 403, message: "Le choix de l'adresse est réservé aux offres payantes." },
  invalid_local_part: {
    status: 422,
    message: "Adresse invalide : 3 à 40 caractères parmi a-z, 0-9, point, tiret et tiret bas, sans commencer ni finir par un symbole.",
  },
  reserved_local_part: { status: 422, message: "Ce nom d'adresse est réservé." },
  address_unavailable: { status: 409, message: "Cette adresse n'est pas disponible." },
  too_many_active: { status: 429, message: "Nombre maximal d'adresses actives atteint pour votre offre." },
  rate_limited: { status: 429, message: "Trop de créations d'adresses. Réessayez plus tard." },
  no_domain_available: { status: 503, message: "Aucun domaine n'est disponible pour le moment." },
};

export type CreateInboxResult = { ok: true; inbox: Inbox; domain: Domain } | { ok: false; error: CreateInboxError };

const LOCAL_PART = /^[a-z0-9](?:[a-z0-9._-]{1,38}[a-z0-9])$/;
const RESERVED = new Set([
  "abuse", "admin", "administrator", "billing", "contact", "dmarc", "help", "hostmaster", "info",
  "legal", "mailer-daemon", "noreply", "no-reply", "postmaster", "privacy", "root", "security",
  "support", "webmaster", "www", "ssl-admin", "admin.ssl", "compliance", "rgpd", "gdpr", "dpo",
]);

export function validateLocalPart(value: string): "ok" | "invalid_local_part" | "reserved_local_part" {
  const v = value.trim().toLowerCase();
  if (!LOCAL_PART.test(v) || /[._-]{2}/.test(v)) return "invalid_local_part";
  if (RESERVED.has(v)) return "reserved_local_part";
  return "ok";
}

export function inboxOwnerCondition(owner: Owner) {
  return owner.kind === "user" ? eq(inboxes.ownerUserId, owner.userId) : eq(inboxes.ownerSessionId, owner.sessionId);
}

function ownerColumns(owner: Owner) {
  return owner.kind === "user"
    ? { ownerUserId: owner.userId, ownerSessionId: null }
    : { ownerSessionId: owner.sessionId, ownerUserId: null };
}

/** Domaines actifs, avec l'indication de ceux que l'offre permet d'utiliser. */
export async function listDomains(db: Database, plan: ActivePlan) {
  const rows = await db.select().from(domains).where(eq(domains.isActive, true)).orderBy(asc(domains.name));
  return rows.map((d) => ({ name: d.name, isPrivate: d.isPrivate, allowed: !d.isPrivate || plan.limits.privateDomains }));
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export interface CreateInboxInput {
  owner: Owner;
  plan: ActivePlan;
  source: "web" | "api";
  /** IP pseudonymisée ; null pour les appels API (limités par clé). */
  ipHash: string | null;
  domain?: string;
  localPart?: string;
  now?: Date;
}

export async function createInbox(db: Database, input: CreateInboxInput): Promise<CreateInboxResult> {
  const now = input.now ?? new Date();
  const { owner, plan } = input;

  // 1. Domaine
  let domain: Domain | undefined;
  if (input.domain) {
    const name = input.domain.trim().toLowerCase();
    [domain] = await db.select().from(domains).where(and(eq(domains.name, name), eq(domains.isActive, true))).limit(1);
    if (!domain) return { ok: false, error: "domain_not_found" };
    if (domain.isPrivate && !plan.limits.privateDomains) return { ok: false, error: "domain_not_allowed" };
  } else {
    [domain] = await db
      .select()
      .from(domains)
      .where(and(eq(domains.isActive, true), eq(domains.isPrivate, false)))
      .orderBy(sql`random()`)
      .limit(1);
    if (!domain) return { ok: false, error: "no_domain_available" };
  }

  // 2. Préfixe personnalisé
  let custom: string | null = null;
  if (input.localPart !== undefined && input.localPart !== "") {
    if (!plan.limits.customLocalPart) return { ok: false, error: "custom_not_allowed" };
    const check = validateLocalPart(input.localPart);
    if (check !== "ok") return { ok: false, error: check };
    custom = input.localPart.trim().toLowerCase();
  }

  // 3. Limites de débit (par propriétaire, puis par IP pour le web)
  const perOwner = await consumeRateLimit(db, `inbox:create:${ownerKey(owner)}`, plan.limits.inboxCreatesPerHour, 3600, now);
  if (!perOwner.allowed) return { ok: false, error: "rate_limited" };
  if (input.ipHash) {
    const perIp = await consumeRateLimit(db, `inbox:create:ip:${input.ipHash}`, ABUSE_LIMITS.inboxCreatesPerHourPerIp, 3600, now);
    if (!perIp.allowed) return { ok: false, error: "rate_limited" };
  }

  const expiresAt = computeInboxExpiry(plan, now);
  const ownerUserId = owner.kind === "user" ? owner.userId : null;

  // 4. Création atomique : verrou par propriétaire, quota d'adresses actives, registre des adresses.
  for (let attempt = 0; attempt < (custom ? 1 : 5); attempt++) {
    const localPart = custom ?? randomReadable(10);
    const address = `${localPart}@${domain.name}`;
    try {
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerKey(owner)}))`);
        const [{ active }] = await tx
          .select({ active: count() })
          .from(inboxes)
          .where(and(inboxOwnerCondition(owner), eq(inboxes.status, "active"), gt(inboxes.expiresAt, now)));
        if (active >= plan.limits.maxActiveInboxes) return "too_many_active" as const;

        const addressHash = sha256Hex(address);
        const inserted = await tx
          .insert(usedAddresses)
          .values({ addressHash, ownerUserId })
          .onConflictDoNothing()
          .returning({ addressHash: usedAddresses.addressHash });
        if (inserted.length === 0) {
          // Adresse déjà attribuée : seul le même compte peut la reprendre (alias personnel).
          const [previous] = await tx.select().from(usedAddresses).where(eq(usedAddresses.addressHash, addressHash));
          if (!ownerUserId || previous?.ownerUserId !== ownerUserId) return "taken" as const;
        }

        const [inbox] = await tx
          .insert(inboxes)
          .values({
            localPart,
            domainId: domain.id,
            address,
            ...ownerColumns(owner),
            tier: plan.tier,
            isCustom: custom !== null,
            source: input.source,
            createdAt: now,
            expiresAt,
          })
          .returning();
        return inbox;
      });
      if (result === "too_many_active") return { ok: false, error: "too_many_active" };
      if (result === "taken") {
        if (custom) return { ok: false, error: "address_unavailable" };
        continue;
      }
      return { ok: true, inbox: result, domain };
    } catch (err) {
      if (isUniqueViolation(err)) {
        if (custom) return { ok: false, error: "address_unavailable" };
        continue;
      }
      throw err;
    }
  }
  return { ok: false, error: "address_unavailable" };
}

/** Boîtes actives et non expirées du propriétaire. */
export async function listInboxes(db: Database, owner: Owner, now = new Date()) {
  return db
    .select({
      id: inboxes.id,
      address: inboxes.address,
      tier: inboxes.tier,
      isCustom: inboxes.isCustom,
      createdAt: inboxes.createdAt,
      expiresAt: inboxes.expiresAt,
    })
    .from(inboxes)
    .where(and(inboxOwnerCondition(owner), eq(inboxes.status, "active"), gt(inboxes.expiresAt, now)))
    .orderBy(asc(inboxes.createdAt));
}

/**
 * Boîte appartenant au propriétaire, active et non expirée ; sinon null.
 * Le même résultat (null → 404) est renvoyé pour « inexistante » et « pas à vous ».
 */
export async function getOwnedInbox(db: Database, owner: Owner, where: { id: string } | { address: string }, now = new Date()) {
  const match = "id" in where ? eq(inboxes.id, where.id) : eq(inboxes.address, where.address.trim().toLowerCase());
  const [inbox] = await db
    .select()
    .from(inboxes)
    .where(and(match, inboxOwnerCondition(owner), eq(inboxes.status, "active"), gt(inboxes.expiresAt, now)))
    .limit(1);
  return inbox ?? null;
}

/** Suppression immédiate (messages compris). L'adresse reste dans le registre : jamais réattribuée à un tiers. */
export async function deleteOwnedInbox(db: Database, owner: Owner, inboxId: string): Promise<boolean> {
  const deleted = await db
    .delete(inboxes)
    .where(and(eq(inboxes.id, inboxId), inboxOwnerCondition(owner)))
    .returning({ id: inboxes.id });
  return deleted.length > 0;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
