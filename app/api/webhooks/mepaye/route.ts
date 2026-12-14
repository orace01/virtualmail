import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireEnv } from "@/lib/config/env";
import { getDb } from "@/lib/db/client";
import { transactions, webhookEvents } from "@/lib/db/schema";
import { reconcileTransaction } from "@/lib/domain/payments";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { errorSummary, logEvent } from "@/lib/log";
import { MepayeError, verifyMepayeSignature } from "@/lib/mepaye";
import { decodeUtf8, HttpError, readBodyLimited } from "@/lib/security/request";

const MAX_BODY_BYTES = 64 * 1024;

const eventSchema = z.object({
  event: z.string().max(100),
  data: z.object({
    id: z.string().max(100),
    externalReference: z.string().max(200).nullish(),
  }),
});

function parseEvent(raw: Uint8Array) {
  let value: unknown;
  try {
    value = JSON.parse(decodeUtf8(raw));
  } catch {
    throw new HttpError(400, "invalid_json", "JSON invalide.");
  }
  return eventSchema.parse(value);
}

/**
 * Notification Mepaye. La signature est vérifiée sur le corps BRUT ; le contenu n'est qu'un
 * déclencheur : l'activation dépend uniquement de la relecture du paiement par `GET`.
 * La signature n'étant pas horodatée, le rejeu est neutralisé par le dédoublonnage sur
 * `X-Mepaye-Delivery` et par l'activation idempotente.
 */
export async function POST(request: Request) {
  try {
    const secret = requireEnv("MEPAYE_WEBHOOK_SECRET");
    const raw = await readBodyLimited(request, MAX_BODY_BYTES);
    if (!verifyMepayeSignature(raw, request.headers.get("x-mepaye-signature"), secret)) {
      return jsonError(401, "invalid_signature", "Signature invalide.");
    }
    const deliveryId = request.headers.get("x-mepaye-delivery") ?? "";
    if (!/^[\x21-\x7e]{1,200}$/.test(deliveryId)) return jsonError(400, "missing_delivery", "Identifiant de livraison absent.");

    const { event, data } = parseEvent(raw);
    const db = getDb();

    await db
      .insert(webhookEvents)
      .values({ provider: "mepaye", deliveryId, eventType: event, providerPaymentId: data.id })
      .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.deliveryId] });
    const delivery = and(eq(webhookEvents.provider, "mepaye"), eq(webhookEvents.deliveryId, deliveryId));
    const [stored] = await db.select().from(webhookEvents).where(delivery).limit(1);
    if (stored.processedAt) return json({ status: "duplicate" });

    const done = async (outcome: string) => {
      await db.update(webhookEvents).set({ processedAt: new Date(), outcome }).where(delivery);
      return json({ status: "ok" });
    };

    const [byId] = await db.select().from(transactions).where(eq(transactions.providerPaymentId, data.id)).limit(1);
    let transaction = byId;
    if (!transaction && data.externalReference) {
      // Identifiant inconnu : rapprochement par référence, uniquement si aucun paiement n'est déjà rattaché.
      const [byReference] = await db
        .select()
        .from(transactions)
        .where(eq(transactions.externalReference, data.externalReference))
        .limit(1);
      if (byReference && !byReference.providerPaymentId && /^[A-Za-z0-9_-]{1,100}$/.test(data.id)) {
        await db.update(transactions).set({ providerPaymentId: data.id }).where(eq(transactions.id, byReference.id));
        transaction = byReference;
      }
    }
    // Paiement qui n'est pas le nôtre (autre produit de la boutique) : accusé de réception, sans réessai.
    if (!transaction) return done("unknown_transaction");

    try {
      return await done(await reconcileTransaction(db, transaction.id));
    } catch (err) {
      if (!(err instanceof MepayeError)) throw err;
      // Non marqué comme traité : Mepaye réessaiera, et le cron repassera.
      logEvent("warn", "webhook_reconcile_failed", { transactionId: transaction.id, detail: errorSummary(err) });
      return jsonError(503, "retry_later", "Vérification momentanément impossible.");
    }
  } catch (err) {
    return handleRouteError(err, "webhooks/mepaye");
  }
}
