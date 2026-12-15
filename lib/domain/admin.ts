/**
 * Actions d'exploitation (CLI `pnpm admin`). Volontairement sans route HTTP : aucune surface
 * d'administration exposée sur le site. Chaque action est inscrite au journal d'audit.
 * Pas d'import `server-only` : ce module est aussi chargé par un script Node.
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";

type Db = NodePgDatabase<typeof s>;

async function audit(db: Db, action: string, targetType: string, targetId: string) {
  await db.insert(s.auditLog).values({ actorType: "admin", action, targetType, targetId });
}

export function listOpenReports(db: Db) {
  return db.select().from(s.abuseReports).where(eq(s.abuseReports.status, "open")).orderBy(desc(s.abuseReports.createdAt)).limit(100);
}

export async function closeReport(db: Db, id: string, status: "actioned" | "dismissed"): Promise<boolean> {
  const rows = await db
    .update(s.abuseReports)
    .set({ status, reviewedAt: new Date() })
    .where(eq(s.abuseReports.id, id))
    .returning({ id: s.abuseReports.id });
  if (rows.length) await audit(db, `report.${status}`, "abuse_report", id);
  return rows.length > 0;
}

/** Une boîte suspendue ne reçoit plus rien et n'est plus lisible. */
export async function setInboxSuspended(db: Db, address: string, suspended: boolean): Promise<boolean> {
  const rows = await db
    .update(s.inboxes)
    .set({ status: suspended ? "suspended" : "active" })
    .where(eq(s.inboxes.address, address.trim().toLowerCase()))
    .returning({ id: s.inboxes.id });
  if (rows.length) await audit(db, suspended ? "inbox.suspend" : "inbox.restore", "inbox", rows[0].id);
  return rows.length > 0;
}

/** Suspension d'un compte : sessions révoquées ; ses clés API et la réception sont refusées. */
export async function setUserSuspended(db: Db, email: string, suspended: boolean): Promise<boolean> {
  const rows = await db
    .update(s.users)
    .set({ status: suspended ? "suspended" : "active", suspendedAt: suspended ? new Date() : null })
    .where(eq(s.users.email, email.trim().toLowerCase()))
    .returning({ id: s.users.id });
  if (!rows.length) return false;
  if (suspended) {
    await db
      .update(s.sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(s.sessions.userId, rows[0].id), isNull(s.sessions.revokedAt)));
  }
  await audit(db, suspended ? "user.suspend" : "user.restore", "user", rows[0].id);
  return true;
}

const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Ajoute ou met à jour un domaine de réception (le DNS et le Worker restent à configurer). */
export async function addDomain(db: Db, name: string, isPrivate: boolean): Promise<string> {
  const domain = name.trim().toLowerCase();
  if (!DOMAIN_RE.test(domain)) throw new Error("Nom de domaine invalide.");
  await db
    .insert(s.domains)
    .values({ name: domain, isPrivate, isActive: true })
    .onConflictDoUpdate({ target: s.domains.name, set: { isPrivate, isActive: true } });
  await audit(db, "domain.add", "domain", domain);
  return domain;
}

/** Un domaine désactivé ne sert plus à créer des adresses et refuse les messages. */
export async function setDomainActive(db: Db, name: string, isActive: boolean): Promise<boolean> {
  const domain = name.trim().toLowerCase();
  const rows = await db.update(s.domains).set({ isActive }).where(eq(s.domains.name, domain)).returning({ id: s.domains.id });
  if (rows.length) await audit(db, isActive ? "domain.enable" : "domain.disable", "domain", domain);
  return rows.length > 0;
}

export function listDomainRows(db: Db) {
  return db.select().from(s.domains).orderBy(s.domains.name);
}
