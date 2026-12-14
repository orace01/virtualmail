import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { Database } from "@/lib/db/client";

/** Durées de conservation des données techniques (à reprendre dans la politique de confidentialité). */
export const RETENTION = {
  rateLimitsHours: 24,
  loginTokensHours: 24,
  revokedSessionsHours: 24,
  webhookEventsDays: 90,
  auditLogDays: 365,
  closedAbuseReportsDays: 365,
} as const;

const BATCH = 5000;
const MAX_BATCHES = 20;

async function deleteInBatches(db: Database, table: string, condition: SQL): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const result = await db.execute(
      sql`DELETE FROM ${sql.identifier(table)} WHERE ctid IN (SELECT ctid FROM ${sql.identifier(table)} WHERE ${condition} LIMIT ${BATCH})`,
    );
    const n = result.rowCount ?? 0;
    total += n;
    if (n < BATCH) break;
  }
  return total;
}

/**
 * Supprime les données expirées. L'accès est déjà refusé dès l'expiration (contrôle à chaque requête) :
 * ce nettoyage garantit la suppression effective annoncée dans la politique de conservation.
 */
export async function cleanupExpired(db: Database, now = new Date()) {
  const at = now.toISOString();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
  const daysAgo = (d: number) => hoursAgo(d * 24);

  return {
    messages: await deleteInBatches(db, "messages", sql`expires_at <= ${at}::timestamptz`),
    inboxes: await deleteInBatches(db, "inboxes", sql`expires_at <= ${at}::timestamptz`),
    sessions: await deleteInBatches(
      db,
      "sessions",
      sql`expires_at <= ${at}::timestamptz OR revoked_at <= ${hoursAgo(RETENTION.revokedSessionsHours)}::timestamptz`,
    ),
    rateLimits: await deleteInBatches(db, "rate_limits", sql`window_start <= ${hoursAgo(RETENTION.rateLimitsHours)}::timestamptz`),
    loginTokens: await deleteInBatches(db, "login_tokens", sql`expires_at <= ${hoursAgo(RETENTION.loginTokensHours)}::timestamptz`),
    webhookEvents: await deleteInBatches(db, "webhook_events", sql`received_at <= ${daysAgo(RETENTION.webhookEventsDays)}::timestamptz`),
    auditLog: await deleteInBatches(db, "audit_log", sql`created_at <= ${daysAgo(RETENTION.auditLogDays)}::timestamptz`),
    abuseReports: await deleteInBatches(
      db,
      "abuse_reports",
      sql`status <> 'open' AND created_at <= ${daysAgo(RETENTION.closedAbuseReportsDays)}::timestamptz`,
    ),
  };
}
