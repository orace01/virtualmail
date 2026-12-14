import { requireEnv } from "@/lib/config/env";
import { getDb } from "@/lib/db/client";
import { ingestInboundMessage } from "@/lib/domain/messages";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { INBOUND_MAX_BODY_BYTES, inboundPayloadSchema } from "@/lib/inbound/schema";
import { logEvent } from "@/lib/log";
import { safeEqual } from "@/lib/security/crypto";
import { readJson } from "@/lib/security/request";

/**
 * Réception d'un e-mail normalisé par le Cloudflare Email Worker (contrat v1,
 * docs/cloudflare-email-worker.md). Codes de réponse et réaction du Worker : voir §2.2.
 */
export async function POST(request: Request) {
  try {
    const expected = requireEnv("INBOUND_WEBHOOK_SECRET");
    const provided = request.headers.get("x-webhook-secret");
    if (!provided || !safeEqual(provided, expected)) {
      return jsonError(401, "unauthorized", "Non autorisé.");
    }

    const body = await readJson(request, INBOUND_MAX_BODY_BYTES);
    const payload = inboundPayloadSchema.parse(body);

    const result = await ingestInboundMessage(getDb(), payload);
    logEvent("info", "inbound_message", { outcome: result.outcome, inboxId: result.inboxId, size: payload.rawSize });

    switch (result.outcome) {
      case "stored":
      case "duplicate":
        return json({ status: result.outcome });
      case "not_found":
        return jsonError(404, "unknown_recipient", "Adresse inconnue ou expirée.");
      case "full":
        return jsonError(429, "inbox_full", "Boîte pleine.");
    }
  } catch (err) {
    return handleRouteError(err, "webhooks/inbound");
  }
}
