import "server-only";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { getSiteConfig } from "@/lib/config/site";
import type { Database } from "@/lib/db/client";
import { domains, entitlements, inboxes, loginTokens, sessions, transactions, usedAddresses, users, type User } from "@/lib/db/schema";
import { ensureEntitlement, sessionHasEntitlement } from "@/lib/domain/entitlements";
import { renderEmail, sendTransactionalEmail } from "@/lib/resend";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { HttpError } from "@/lib/security/request";
import { createSession, type CurrentSession } from "./session";

export const LOGIN_TOKEN_TTL_MS = 15 * 60 * 1000;
export const CLAIM_TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;
export const LOGIN_REQUESTS_PER_HOUR_PER_IP = 10;
export const LOGIN_REQUESTS_PER_HOUR_PER_EMAIL = 5;
export const VERIFY_ATTEMPTS_PER_HOUR_PER_IP = 30;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Refuse un compte sur une adresse de nos propres domaines de boîtes (elle expirerait). */
export async function assertPermanentEmail(db: Database, email: string): Promise<void> {
  const domain = email.split("@")[1] ?? "";
  const [own] = await db.select({ id: domains.id }).from(domains).where(eq(domains.name, domain)).limit(1);
  if (own) {
    throw new HttpError(422, "temporary_email_refused", "Utilisez une adresse e-mail permanente pour votre compte.");
  }
}

/** Lien de connexion : le jeton est dans le fragment (#), jamais envoyé au serveur ni journalisé. */
export function verificationUrl(token: string): string {
  return new URL(`/connexion/verifier#token=${token}`, getSiteConfig().url).toString();
}

async function createLoginToken(
  db: Database,
  input: { email: string; purpose: "login" | "claim_purchase"; sessionId: string | null; transactionId?: string | null },
  now = new Date(),
): Promise<string> {
  const token = randomToken(32);
  const ttl = input.purpose === "login" ? LOGIN_TOKEN_TTL_MS : CLAIM_TOKEN_TTL_MS;
  await db.insert(loginTokens).values({
    tokenHash: sha256Hex(token),
    email: input.email,
    purpose: input.purpose,
    sessionId: input.sessionId,
    transactionId: input.transactionId ?? null,
    createdAt: now,
    expiresAt: new Date(now.getTime() + ttl),
  });
  return token;
}

export async function sendLoginLink(db: Database, email: string, sessionId: string | null): Promise<void> {
  const token = await createLoginToken(db, { email, purpose: "login", sessionId });
  const site = getSiteConfig();
  const { text, html } = renderEmail({
    siteName: site.name,
    title: `Votre lien de connexion à ${site.name}`,
    paragraphs: [
      "Cliquez sur le bouton ci-dessous pour vous connecter. Le lien est valable 15 minutes et ne fonctionne qu'une fois.",
      "Les adresses temporaires et les achats de ce navigateur seront rattachés à votre compte.",
    ],
    action: { label: "Me connecter", url: verificationUrl(token) },
    footer: "Si vous n'avez pas demandé ce lien, ignorez ce message : aucun compte ne sera créé.",
  });
  await sendTransactionalEmail({ to: email, subject: `Connexion à ${site.name}`, text, html });
}

export async function sendPurchaseClaimLink(db: Database, input: { email: string; transactionId: string; productName: string }) {
  const token = await createLoginToken(db, { email: input.email, purpose: "claim_purchase", sessionId: null, transactionId: input.transactionId });
  const site = getSiteConfig();
  const { text, html } = renderEmail({
    siteName: site.name,
    title: `Votre achat : ${input.productName}`,
    paragraphs: [
      "Votre paiement est confirmé et votre offre est active dans le navigateur utilisé pour l'achat.",
      "Pour la retrouver sur un autre appareil ou après avoir effacé vos cookies, rattachez-la à un compte avec ce lien (valable 7 jours, une seule fois).",
    ],
    action: { label: "Rattacher mon achat à mon compte", url: verificationUrl(token) },
    footer: "Paiement traité par Mepaye. Conformément aux conditions de vente acceptées, l'offre n'est pas remboursable.",
  });
  await sendTransactionalEmail({
    to: input.email,
    subject: `${site.name} : votre achat est confirmé`,
    text,
    html,
    idempotencyKey: `claim-${input.transactionId}`,
  });
}

type LoginToken = typeof loginTokens.$inferSelect;

/** Jeton encore utilisable, sans le consommer. */
async function findValidToken(db: Database, token: string, now: Date): Promise<LoginToken | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .select()
    .from(loginTokens)
    .where(and(eq(loginTokens.tokenHash, sha256Hex(token)), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

/**
 * Vrai si le navigateur anonyme courant est celui qui a demandé le lien, ou celui qui a
 * effectué l'achat. Seul ce cas permet de rattacher ses éléments au compte.
 */
async function isOriginBrowser(db: Database, row: LoginToken, current: CurrentSession | null): Promise<boolean> {
  if (!current || current.user) return false;
  if (row.sessionId === current.session.id) return true;
  if (row.purpose !== "claim_purchase" || !row.transactionId) return false;
  const [purchase] = await db
    .select({ sessionId: transactions.ownerSessionId })
    .from(transactions)
    .where(eq(transactions.id, row.transactionId))
    .limit(1);
  return purchase?.sessionId === current.session.id;
}

/**
 * Aperçu d'un jeton valide SANS le consommer : la page de confirmation affiche le compte
 * concerné (protection contre la connexion forcée à un compte tiers).
 */
export async function peekLoginToken(db: Database, token: string, current: CurrentSession | null, now = new Date()) {
  const row = await findValidToken(db, token, now);
  if (!row) return null;
  return {
    email: row.email,
    purpose: row.purpose,
    /** Faux si ce n'est pas le navigateur d'origine : rien d'anonyme ne sera rattaché. */
    sameBrowser: await isOriginBrowser(db, row, current),
  };
}

/** Consomme un jeton (usage unique, atomique). */
async function consumeToken(db: Database, token: string, now: Date) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .update(loginTokens)
    .set({ usedAt: now })
    .where(and(eq(loginTokens.tokenHash, sha256Hex(token)), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, now)))
    .returning();
  return row ?? null;
}

/** Transfère au compte tout ce que possédait une session anonyme. */
async function claimSession(db: Database, sessionId: string, userId: string) {
  await db.transaction(async (tx) => {
    const moved = await tx
      .update(inboxes)
      .set({ ownerSessionId: null, ownerUserId: userId })
      .where(eq(inboxes.ownerSessionId, sessionId))
      .returning({ address: inboxes.address });
    if (moved.length > 0) {
      await tx
        .update(usedAddresses)
        .set({ ownerUserId: userId })
        .where(and(inArray(usedAddresses.addressHash, moved.map((m) => sha256Hex(m.address))), isNull(usedAddresses.ownerUserId)));
    }
    await tx.update(entitlements).set({ ownerSessionId: null, ownerUserId: userId }).where(eq(entitlements.ownerSessionId, sessionId));
    await tx.update(transactions).set({ ownerSessionId: null, ownerUserId: userId }).where(eq(transactions.ownerSessionId, sessionId));
  });
}

/** Rattache un achat précis (lien de récupération reçu par e-mail). */
async function claimTransaction(db: Database, transactionId: string, userId: string, now: Date) {
  await db.transaction(async (tx) => {
    const [purchase] = await tx
      .update(transactions)
      .set({ ownerSessionId: null, ownerUserId: userId })
      .where(eq(transactions.id, transactionId))
      .returning();
    await tx
      .update(entitlements)
      .set({ ownerSessionId: null, ownerUserId: userId })
      .where(eq(entitlements.sourceTransactionId, transactionId));
    // Droit perdu avec la session d'achat : recréé sur la période d'origine uniquement.
    if (purchase) await ensureEntitlement(tx, purchase, now);
  });
}

/**
 * Finalise la connexion. Seul le navigateur qui présente le jeton est connecté.
 * Les éléments anonymes ne sont rattachés que si ce navigateur est celui qui a demandé le lien.
 */
export async function completeLogin(
  db: Database,
  token: string,
  current: CurrentSession | null,
  now = new Date(),
): Promise<{ user: User; sessionToken: string }> {
  const invalid = () => new HttpError(400, "invalid_token", "Lien invalide, expiré ou déjà utilisé. Demandez un nouveau lien.");
  const pending = await findValidToken(db, token, now);
  if (!pending) throw invalid();
  const fromOrigin = await isOriginBrowser(db, pending, current);
  // La connexion remplacerait le cookie : un pass anonyme d'un autre navigateur serait perdu.
  if (current && !current.user && !fromOrigin && (await sessionHasEntitlement(db, current.session.id, now))) {
    throw new HttpError(
      409,
      "purchase_would_be_lost",
      "Ce navigateur détient un pass actif. Pour ne pas le perdre, demandez le lien de connexion depuis ce navigateur.",
    );
  }
  const row = await consumeToken(db, token, now);
  if (!row) throw invalid();

  await db.insert(users).values({ email: row.email }).onConflictDoNothing({ target: users.email });
  const [user] = await db.select().from(users).where(eq(users.email, row.email)).limit(1);
  if (user.status !== "active") throw new HttpError(403, "account_suspended", "Ce compte est suspendu.");

  if (current && fromOrigin) await claimSession(db, current.session.id, user.id);
  if (row.purpose === "claim_purchase" && row.transactionId) {
    await claimTransaction(db, row.transactionId, user.id, now);
  }

  // Nouvelle session (rotation) : l'ancienne est révoquée.
  if (current) await db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, current.session.id));
  const { token: sessionToken } = await createSession(db, user.id, now);
  return { user, sessionToken };
}
