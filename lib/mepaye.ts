import "server-only";
import { z } from "zod";
import { getEnv, requireEnv } from "@/lib/config/env";
import { hmacSha256Hex, safeEqual } from "@/lib/security/crypto";

/**
 * Client Mepaye, construit uniquement à partir de `docs/mepaye-api.md` (section 1).
 * Aucune valeur secrète, aucun corps de réponse et aucune donnée d'acheteur dans les erreurs.
 */
export const MEPAYE_BASE_URL = "https://mepaye.com/api/v1";
export const MEPAYE_CHECKOUT_HOST = "pay.mepaye.com";
const TIMEOUT_MS = 10_000;

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "cancelled", "refunded", "expired"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export class MepayeError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number | null,
  ) {
    super(`Mepaye : ${code}${status ? ` (HTTP ${status})` : ""}`);
    this.name = "MepayeError";
  }
}

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
/** `payment_status` est le champ canonique ; toute valeur inconnue se lit « pending ». */
const statusSchema = z
  .string()
  .transform((v): PaymentStatus => ((PAYMENT_STATUSES as readonly string[]).includes(v) ? (v as PaymentStatus) : "pending"));

const createResponseSchema = z.object({
  id: idSchema,
  payment_status: statusSchema,
  test: z.boolean(),
  payment_url: z.string().max(2000),
});

const paymentSchema = z.object({
  id: idSchema,
  externalReference: z.string().nullish(),
  payment_status: statusSchema,
  amount: z.number().int(),
  currency: z.string(),
  test: z.boolean(),
});

const errorSchema = z.object({ error: z.object({ code: z.string().regex(/^[a-z0-9_]{1,64}$/) }) });

export interface Payment {
  id: string;
  externalReference: string | null;
  status: PaymentStatus;
  amount: number;
  currency: string;
  isTest: boolean;
}

export interface CreatedPayment {
  id: string;
  status: PaymentStatus;
  isTest: boolean;
  paymentUrl: string;
}

/** Mode attendu d'après le préfixe de la clé. En production, une clé de test est refusée (voir env). */
export function mepayeMode(): "test" | "live" {
  return requireEnv("MEPAYE_API_KEY").startsWith("mp_test_") ? "test" : "live";
}

async function call(path: string, init: RequestInit): Promise<unknown> {
  const key = requireEnv("MEPAYE_API_KEY");
  let response: Response;
  try {
    response = await fetch(`${MEPAYE_BASE_URL}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${key}` },
      // Jamais de redirection : la clé ne doit pas être renvoyée ailleurs.
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new MepayeError("network_error", null);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorSchema.safeParse(body);
    throw new MepayeError(parsed.success ? parsed.data.error.code : "http_error", response.status);
  }
  return body;
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MepayeError("invalid_response", null);
  return result.data;
}

/** L'acheteur ne doit être redirigé que vers la page de paiement documentée. */
export function assertCheckoutUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MepayeError("invalid_payment_url", null);
  }
  if (url.protocol !== "https:" || url.hostname !== MEPAYE_CHECKOUT_HOST || url.port || url.username || url.password) {
    throw new MepayeError("invalid_payment_url", null);
  }
  return url.toString();
}

export async function createPayment(input: {
  idempotencyKey: string;
  amountMinor: number;
  currency: string;
  externalReference: string;
  productName: string;
  successUrl: string;
  buyerEmail?: string | null;
}): Promise<CreatedPayment> {
  // Aucun paiement réel pendant le développement.
  if (getEnv().NODE_ENV !== "production" && mepayeMode() === "live") {
    throw new MepayeError("live_key_refused_outside_production", null);
  }
  const body = await call("/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
    body: JSON.stringify({
      amount: input.amountMinor,
      currency: input.currency,
      externalReference: input.externalReference,
      productName: input.productName.slice(0, 120),
      success_url: input.successUrl,
      ...(input.buyerEmail ? { buyer: { email: input.buyerEmail } } : {}),
    }),
  });
  const data = parse(createResponseSchema, body);
  return { id: data.id, status: data.payment_status, isTest: data.test, paymentUrl: assertCheckoutUrl(data.payment_url) };
}

/** État faisant foi d'un paiement. */
export async function getPayment(id: string): Promise<Payment> {
  if (!idSchema.safeParse(id).success) throw new MepayeError("invalid_id", null);
  const data = parse(paymentSchema, await call(`/payments/${encodeURIComponent(id)}`, { method: "GET" }));
  return {
    id: data.id,
    externalReference: data.externalReference ?? null,
    status: data.payment_status,
    amount: data.amount,
    currency: data.currency,
    isTest: data.test,
  };
}

/** `X-Mepaye-Signature: sha256=<hex>` = HMAC-SHA256 du corps BRUT avec le secret du webhook. */
export function verifyMepayeSignature(rawBody: Uint8Array, header: string | null, secret: string): boolean {
  if (!header) return false;
  return safeEqual(header, `sha256=${hmacSha256Hex(secret, Buffer.from(rawBody))}`);
}
