/**
 * Logique du Worker, indépendante du runtime (testable dans Node avec un faux message).
 * Réaction aux réponses de l'application : docs/cloudflare-email-worker.md §2.2.
 * Aucune adresse, aucun contenu ni secret n'est journalisé.
 */
import PostalMime from "postal-mime";
import { buildPayload } from "./normalize";

export interface WorkerEnv {
  APP_URL: string;
  INBOUND_WEBHOOK_SECRET: string;
  CRON_SECRET?: string;
  MAX_MESSAGE_BYTES?: string;
}

/** Sous-ensemble de ForwardableEmailMessage utilisé ici (jamais forward() ni reply()). */
export interface IncomingEmail {
  readonly from: string;
  readonly to: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
}

export const DEFAULT_MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

/** Erreur qui doit remonter : Cloudflare répond alors 4xx temporaire et l'expéditeur réessaiera. */
export class TemporaryFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemporaryFailure";
  }
}

function maxMessageBytes(env: WorkerEnv): number {
  const parsed = Number(env.MAX_MESSAGE_BYTES);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 25 * 1024 * 1024) : DEFAULT_MAX_MESSAGE_BYTES;
}

export async function handleEmail(message: IncomingEmail, env: WorkerEnv, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!env.APP_URL || !env.INBOUND_WEBHOOK_SECRET) {
    throw new TemporaryFailure("Worker non configuré (APP_URL ou INBOUND_WEBHOOK_SECRET manquant)");
  }
  if (message.rawSize > maxMessageBytes(env)) {
    message.setReject("Message trop volumineux");
    console.log(JSON.stringify({ event: "rejected", reason: "too_large", size: message.rawSize }));
    return;
  }

  // message.raw ne peut être lu qu'une fois : on l'analyse une seule fois.
  const parsed = await PostalMime.parse(message.raw, { attachmentEncoding: "arraybuffer" });
  const payload = await buildPayload({
    parsed,
    envelopeFrom: message.from,
    envelopeTo: message.to,
    rawSize: message.rawSize,
  });

  let response: Response;
  try {
    response = await fetchImpl(new URL("/api/webhooks/inbound", env.APP_URL).toString(), {
      method: "POST",
      headers: { "content-type": "application/json", "x-webhook-secret": env.INBOUND_WEBHOOK_SECRET },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new TemporaryFailure("Application injoignable");
  }

  const status = response.status;
  console.log(JSON.stringify({ event: "delivered", status }));
  if (status >= 200 && status < 300) return;
  if (status === 404) return message.setReject("Adresse inconnue ou expirée");
  if (status === 429) return message.setReject("Boîte pleine");
  if (status === 400 || status === 413 || status === 415 || status === 422) return message.setReject("Message refusé");
  // 401/403 : erreur de configuration ; 5xx : panne. On laisse l'expéditeur réessayer.
  throw new TemporaryFailure(`Réponse inattendue de l'application (${status})`);
}

/** Tâches planifiées : nettoyage et réconciliation des paiements (Cron Triggers). */
export async function runScheduled(env: WorkerEnv, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!env.APP_URL || !env.CRON_SECRET) {
    console.log(JSON.stringify({ event: "cron_skipped", reason: "not_configured" }));
    return;
  }
  for (const path of ["/api/cron/cleanup", "/api/cron/check-payments"]) {
    try {
      const res = await fetchImpl(new URL(path, env.APP_URL).toString(), {
        method: "POST",
        headers: { authorization: `Bearer ${env.CRON_SECRET}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
      });
      console.log(JSON.stringify({ event: "cron", path, status: res.status }));
    } catch {
      console.log(JSON.stringify({ event: "cron", path, status: "network_error" }));
    }
  }
}
