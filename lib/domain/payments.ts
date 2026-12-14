import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { assertPermanentEmail, normalizeEmail, sendPurchaseClaimLink } from "@/lib/auth/magic-link";
import type { CurrentSession } from "@/lib/auth/session";
import { getSiteConfig } from "@/lib/config/site";
import type { Database } from "@/lib/db/client";
import { auditLog, entitlements, products, transactions, type Transaction } from "@/lib/db/schema";
import { errorSummary, logEvent } from "@/lib/log";
import { createPayment, getPayment, MepayeError, mepayeMode } from "@/lib/mepaye";
import { HttpError } from "@/lib/security/request";
import { ensureEntitlement } from "./entitlements";

/** Offres achetables : actives et avec un prix fixé. */
export async function listPurchasableProducts(db: Database) {
  return db
    .select({
      code: products.code,
      name: products.name,
      tier: products.tier,
      priceMinor: products.priceMinor,
      currency: products.currency,
      durationSeconds: products.durationSeconds,
      isActive: products.isActive,
    })
    .from(products)
    .orderBy(asc(products.durationSeconds));
}

/**
 * Crée la transaction locale puis le paiement Mepaye. Le montant vient toujours de la base,
 * jamais du navigateur. Rien n'est activé ici.
 */
export async function createCheckout(
  db: Database,
  input: { current: CurrentSession; productCode: string; email?: string | null },
  now = new Date(),
): Promise<{ paymentUrl: string; reference: string }> {
  const { current } = input;
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.code, input.productCode), eq(products.isActive, true)))
    .limit(1);
  if (!product || product.priceMinor === null) {
    throw new HttpError(404, "product_unavailable", "Cette offre n'est pas disponible à l'achat.");
  }
  if (product.tier === "pro" && !current.user) {
    throw new HttpError(401, "login_required", "Connectez-vous pour souscrire à l'offre Pro.");
  }
  const buyerEmail = current.user?.email ?? (input.email ? normalizeEmail(input.email) : null);
  if (!buyerEmail) {
    throw new HttpError(422, "email_required", "Indiquez une adresse e-mail pour pouvoir retrouver votre achat.");
  }
  if (!current.user) await assertPermanentEmail(db, buyerEmail);

  mepayeMode(); // échoue avant toute écriture si le paiement n'est pas configuré

  const externalReference = `VM-${randomUUID()}`;
  const [transaction] = await db
    .insert(transactions)
    .values({
      productCode: product.code,
      ownerSessionId: current.user ? null : current.session.id,
      ownerUserId: current.user?.id ?? null,
      buyerEmail,
      amountMinor: product.priceMinor,
      currency: product.currency,
      externalReference,
      withdrawalWaiverAt: now,
      createdAt: now,
    })
    .returning();

  const successUrl = new URL("/paiement/retour", getSiteConfig().url);
  successUrl.searchParams.set("ref", externalReference);

  try {
    const payment = await createPayment({
      idempotencyKey: transaction.idempotencyKey,
      amountMinor: transaction.amountMinor,
      currency: transaction.currency,
      externalReference,
      productName: `${getSiteConfig().name} - ${product.name}`,
      successUrl: successUrl.toString(),
      buyerEmail,
    });
    await db
      .update(transactions)
      .set({ providerPaymentId: payment.id, isTest: payment.isTest, status: "pending", updatedAt: now })
      .where(eq(transactions.id, transaction.id));
    return { paymentUrl: payment.paymentUrl, reference: externalReference };
  } catch (err) {
    // Aucun lien de paiement n'a été remis à l'acheteur : il ne peut pas avoir payé.
    await db.update(transactions).set({ status: "failed", updatedAt: now }).where(eq(transactions.id, transaction.id));
    if (err instanceof MepayeError) {
      logEvent("error", "payment_create_failed", { code: err.code, status: err.status, transactionId: transaction.id });
      throw new HttpError(502, "payment_unavailable", "Le service de paiement est indisponible. Aucun montant n'a été débité.");
    }
    throw err;
  }
}

export type ReconcileOutcome = "activated" | "already_active" | "pending" | "failed" | "refunded" | "mismatch" | "skipped";

/**
 * Seule source d'activation : relit le paiement auprès de Mepaye (`GET /payments/{id}`)
 * et n'active que si le statut est `paid` et que montant, devise, référence et mode concordent.
 * Idempotent : peut être appelé par le webhook, la page de retour et le cron.
 */
export async function reconcileTransaction(db: Database, transactionId: string, now = new Date()): Promise<ReconcileOutcome> {
  const [snapshot] = await db.select().from(transactions).where(eq(transactions.id, transactionId)).limit(1);
  if (!snapshot?.providerPaymentId) return "skipped";

  const payment = await getPayment(snapshot.providerPaymentId);
  const expectedTest = mepayeMode() === "test";
  const mismatch = [
    payment.id !== snapshot.providerPaymentId && "id",
    payment.externalReference !== snapshot.externalReference && "reference",
    payment.amount !== snapshot.amountMinor && "amount",
    payment.currency !== snapshot.currency && "currency",
    payment.isTest !== expectedTest && "mode",
  ].filter(Boolean);
  if (mismatch.length > 0) {
    logEvent("error", "payment_mismatch", { transactionId, fields: mismatch.join(",") });
    await db.insert(auditLog).values({
      actorType: "system",
      action: "payment.mismatch",
      targetType: "transaction",
      targetId: transactionId,
      meta: { fields: mismatch.join(",") },
    });
    await db.update(transactions).set({ lastCheckedAt: now }).where(eq(transactions.id, transactionId));
    return "mismatch";
  }

  const outcome = await db.transaction(async (tx): Promise<ReconcileOutcome> => {
    const [locked] = await tx.select().from(transactions).where(eq(transactions.id, transactionId)).for("update");
    const checked = { lastCheckedAt: now, checkCount: locked.checkCount + 1 };
    const save = (values: Partial<Transaction>) =>
      tx.update(transactions).set({ ...checked, ...values }).where(eq(transactions.id, transactionId));

    switch (payment.status) {
      case "paid": {
        if (locked.status === "refunded") {
          await save({});
          return "refunded";
        }
        const paidAt = locked.paidAt ?? now;
        await save({ status: "paid", paidAt, updatedAt: now });
        const created = await ensureEntitlement(tx, { ...locked, status: "paid", paidAt }, now);
        return created ? "activated" : "already_active";
      }
      case "refunded": {
        await save({ status: "refunded", updatedAt: now });
        await tx
          .update(entitlements)
          .set({ status: "revoked", revokedAt: now, revokedReason: "refunded" })
          .where(and(eq(entitlements.sourceTransactionId, transactionId), eq(entitlements.status, "active")));
        return "refunded";
      }
      case "failed":
      case "cancelled":
      case "expired": {
        if (locked.status === "paid" || locked.status === "refunded") {
          logEvent("warn", "payment_status_regression", { transactionId, to: payment.status });
          await save({});
          return "skipped";
        }
        await save({ status: payment.status, updatedAt: now });
        return "failed";
      }
      default:
        await save({});
        return "pending";
    }
  });

  if (outcome === "activated") await notifyBuyer(db, transactionId);
  return outcome;
}

/** Acheteur sans compte : envoie le lien permettant de retrouver l'achat. Un échec d'envoi n'annule rien. */
async function notifyBuyer(db: Database, transactionId: string): Promise<void> {
  const [row] = await db
    .select({ transaction: transactions, productName: products.name })
    .from(transactions)
    .innerJoin(products, eq(products.code, transactions.productCode))
    .where(eq(transactions.id, transactionId))
    .limit(1);
  if (!row || row.transaction.ownerUserId || !row.transaction.buyerEmail) return;
  try {
    await sendPurchaseClaimLink(db, { email: row.transaction.buyerEmail, transactionId, productName: row.productName });
  } catch (err) {
    logEvent("error", "purchase_notification_failed", { transactionId, detail: errorSummary(err) });
  }
}

/** Transaction visible par son propriétaire seulement. */
export async function getOwnedTransaction(db: Database, current: CurrentSession, reference: string) {
  const owned = current.user
    ? eq(transactions.ownerUserId, current.user.id)
    : eq(transactions.ownerSessionId, current.session.id);
  const [row] = await db
    .select({ transaction: transactions, productName: products.name })
    .from(transactions)
    .innerJoin(products, eq(products.code, transactions.productCode))
    .where(and(eq(transactions.externalReference, reference), owned))
    .limit(1);
  return row ?? null;
}

export const CHECK_BATCH_SIZE = 40;
const PENDING_WINDOW_MS = 48 * 3600_000;
const REFUND_WATCH_MS = 14 * 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

/**
 * Filet de sécurité planifié (webhook perdu ou désactivé). Limité à 40 appels par passage
 * (limite Mepaye : 100 requêtes par minute et par clé, partagées).
 */
export async function checkPayments(db: Database, now = new Date()) {
  const abandoned = await db
    .update(transactions)
    .set({ status: "failed", updatedAt: now })
    .where(
      and(
        eq(transactions.status, "created"),
        isNull(transactions.providerPaymentId),
        lt(transactions.createdAt, new Date(now.getTime() - 3600_000)),
      ),
    )
    .returning({ id: transactions.id });

  const due = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        isNotNull(transactions.providerPaymentId),
        or(
          and(eq(transactions.status, "pending"), gt(transactions.createdAt, new Date(now.getTime() - PENDING_WINDOW_MS))),
          and(
            eq(transactions.status, "paid"),
            gt(transactions.paidAt, new Date(now.getTime() - REFUND_WATCH_MS)),
            or(isNull(transactions.lastCheckedAt), lt(transactions.lastCheckedAt, new Date(now.getTime() - DAY_MS))),
          ),
        ),
      ),
    )
    .orderBy(sql`${transactions.status} = 'pending' DESC`, sql`${transactions.lastCheckedAt} ASC NULLS FIRST`, desc(transactions.createdAt))
    .limit(CHECK_BATCH_SIZE);

  const counts = { checked: 0, activated: 0, refunded: 0, errors: 0, abandoned: abandoned.length };
  for (const { id } of due) {
    try {
      const outcome = await reconcileTransaction(db, id, now);
      counts.checked++;
      if (outcome === "activated") counts.activated++;
      if (outcome === "refunded") counts.refunded++;
    } catch (err) {
      counts.errors++;
      logEvent("warn", "payment_check_failed", { transactionId: id, detail: errorSummary(err) });
      if (err instanceof MepayeError && err.status === 429) break;
    }
  }
  return counts;
}
