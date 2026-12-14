/**
 * Contrat Worker Cloudflare → application, version 1.
 * Référence : docs/cloudflare-email-worker.md §2. Tout champ inconnu est refusé.
 */
import { z } from "zod";

export const INBOUND_MAX_BODY_BYTES = 2 * 1024 * 1024;
export const INBOUND_MAX_TEXT_BYTES = 128_000;
export const INBOUND_MAX_HTML_BYTES = 512_000;
export const MAX_RAW_SIZE = 25 * 1024 * 1024;

const maxBytes = (max: number) => (s: string) => Buffer.byteLength(s, "utf8") <= max;
const authResult = z.string().regex(/^[a-z]{1,16}$/);

export const inboundPayloadSchema = z.strictObject({
  version: z.literal(1),
  dedupKey: z.string().regex(/^[a-f0-9]{64}$/),
  envelope: z.strictObject({
    from: z.string().max(512),
    to: z.string().min(3).max(320),
  }),
  messageId: z.string().max(998).nullable(),
  from: z
    .strictObject({
      address: z.string().max(320).nullable(),
      name: z.string().max(256).nullable(),
    })
    .nullable(),
  subject: z.string().max(998).nullable(),
  date: z.iso.datetime({ offset: true }).nullable(),
  text: z.string().refine(maxBytes(INBOUND_MAX_TEXT_BYTES), "texte trop long").nullable(),
  html: z.string().refine(maxBytes(INBOUND_MAX_HTML_BYTES), "HTML trop long").nullable(),
  truncated: z.boolean(),
  attachments: z
    .array(
      z.strictObject({
        filename: z.string().max(255).nullable(),
        mimeType: z.string().max(255),
        size: z.number().int().min(0).max(MAX_RAW_SIZE),
      }),
    )
    .max(20),
  rawSize: z.number().int().min(0).max(MAX_RAW_SIZE),
  auth: z
    .strictObject({
      spf: authResult.optional(),
      dkim: authResult.optional(),
      dmarc: authResult.optional(),
    })
    .nullable(),
});

export type InboundPayload = z.infer<typeof inboundPayloadSchema>;

const EMAIL_SHAPE = /^[^\s@"<>()[\],;:\\]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/;

/** Adresse destinataire normalisée (minuscules, sans espaces) ou null si invalide. */
export function normalizeAddress(address: string): string | null {
  const normalized = address.trim().toLowerCase();
  return EMAIL_SHAPE.test(normalized) && normalized.length <= 320 ? normalized : null;
}
