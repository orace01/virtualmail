import "server-only";
import { and, eq, gt, max, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { entitlements, products, type Transaction } from "@/lib/db/schema";
import { logEvent } from "@/lib/log";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Vrai si cette session anonyme détient un droit payant en cours ou à venir. */
export async function sessionHasEntitlement(db: Database, sessionId: string, now = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(and(eq(entitlements.ownerSessionId, sessionId), eq(entitlements.status, "active"), gt(entitlements.endsAt, now)))
    .limit(1);
  return Boolean(row);
}

/**
 * Crée le droit payant d'une transaction PAYÉE, une seule fois (contrainte d'unicité).
 * La période part de la date de paiement : recréer un droit perdu ne le prolonge jamais.
 * Deux achats du même niveau s'enchaînent au lieu de se chevaucher.
 */
export async function ensureEntitlement(tx: Tx, transaction: Transaction, now = new Date()): Promise<boolean> {
  if (transaction.status !== "paid") return false;
  const [existing] = await tx
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(eq(entitlements.sourceTransactionId, transaction.id))
    .limit(1);
  if (existing) return false;

  const userId = transaction.ownerUserId;
  const sessionId = userId ? null : transaction.ownerSessionId;
  if (!userId && !sessionId) {
    logEvent("warn", "payment_without_owner", { transactionId: transaction.id });
    return false;
  }
  const [product] = await tx.select().from(products).where(eq(products.code, transaction.productCode)).limit(1);

  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId ? `u:${userId}` : `s:${sessionId}`}))`);
  const [{ lastEnd }] = await tx
    .select({ lastEnd: max(entitlements.endsAt) })
    .from(entitlements)
    .where(
      and(
        userId ? eq(entitlements.ownerUserId, userId) : eq(entitlements.ownerSessionId, sessionId!),
        eq(entitlements.tier, product.tier),
        eq(entitlements.status, "active"),
      ),
    );
  const paidAt = transaction.paidAt ?? now;
  const startsAt = lastEnd && lastEnd > paidAt ? lastEnd : paidAt;
  const endsAt = new Date(startsAt.getTime() + product.durationSeconds * 1000);
  if (endsAt <= now) return false;

  const inserted = await tx
    .insert(entitlements)
    .values({
      tier: product.tier,
      productCode: product.code,
      ownerUserId: userId,
      ownerSessionId: sessionId,
      sourceTransactionId: transaction.id,
      startsAt,
      endsAt,
    })
    .onConflictDoNothing({ target: entitlements.sourceTransactionId })
    .returning({ id: entitlements.id });
  return inserted.length > 0;
}
