/**
 * Construction du payload v1 (docs/cloudflare-email-worker.md §2) à partir du message analysé
 * par postal-mime. Fonctions pures, exécutables dans le Worker comme dans Node (tests).
 */
import type { Address, Email } from "postal-mime";

export const MAX_TEXT_BYTES = 128_000;
export const MAX_HTML_BYTES = 512_000;
export const MAX_SUBJECT_CHARS = 998;
export const MAX_ATTACHMENTS = 20;

export interface InboundPayloadV1 {
  version: 1;
  dedupKey: string;
  envelope: { from: string; to: string };
  messageId: string | null;
  from: { address: string | null; name: string | null } | null;
  subject: string | null;
  date: string | null;
  text: string | null;
  html: string | null;
  truncated: boolean;
  attachments: { filename: string | null; mimeType: string; size: number }[];
  rawSize: number;
  auth: { spf?: string; dkim?: string; dmarc?: string } | null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Tronque une chaîne à `maxBytes` octets UTF-8, sans couper un caractère. */
export function truncateUtf8(value: string, maxBytes: number): { value: string; truncated: boolean } {
  const bytes = encoder.encode(value);
  if (bytes.byteLength <= maxBytes) return { value, truncated: false };
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return { value: decoder.decode(bytes.subarray(0, end)), truncated: true };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeMessageId(messageId: string | undefined | null): string | null {
  if (!messageId) return null;
  const normalized = messageId.trim().replace(/^<|>$/g, "").replace(/\s+/g, "");
  return normalized === "" ? null : normalized;
}

/**
 * Clé d'idempotence : stable entre les réessais SMTP pour un même destinataire.
 * Message-ID s'il existe, sinon empreinte du contenu analysé (le brut varie : en-têtes ajoutés par Cloudflare).
 */
export async function computeDedupKey(
  envelopeTo: string,
  parts: { messageId: string | null; fromAddress: string | null; subject: string | null; date: string | null; text: string | null; html: string | null },
): Promise<string> {
  const base = parts.messageId
    ? `mid:${parts.messageId}`
    : `content:${await sha256Hex(
        [parts.fromAddress?.toLowerCase() ?? "", parts.subject ?? "", parts.date ?? "", parts.text ?? "", parts.html ?? ""].join("\n"),
      )}`;
  return sha256Hex(`${envelopeTo.trim().toLowerCase()}\n${base}`);
}

function firstMailbox(address: Address | undefined): { address: string | null; name: string | null } | null {
  if (!address) return null;
  const mailbox = address.group ? address.group[0] : address;
  if (!mailbox) return { address: null, name: address.name ? address.name.slice(0, 256) : null };
  return {
    address: mailbox.address ? mailbox.address.slice(0, 320) : null,
    name: mailbox.name ? mailbox.name.slice(0, 256) : null,
  };
}

function normalizeDate(date: string | undefined): string | null {
  if (!date) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Lit le PREMIER en-tête Authentication-Results, et seulement s'il a été ajouté par
 * Cloudflare (authserv-id `mx.cloudflare.net`). Sinon : résultats indisponibles (null).
 */
export function parseCloudflareAuthResults(headers: Email["headers"]): InboundPayloadV1["auth"] {
  const first = headers.find((h) => h.key === "authentication-results");
  if (!first) return null;
  const value = first.value.replace(/\([^)]*\)/g, " "); // retire les commentaires RFC 5322
  const [authservId, ...rest] = value.split(";");
  if (authservId.trim().split(/\s+/)[0]?.toLowerCase() !== "mx.cloudflare.net") return null;

  const result: NonNullable<InboundPayloadV1["auth"]> = {};
  for (const clause of rest) {
    const match = clause.trim().match(/^(spf|dkim|dmarc)\s*=\s*([a-z]+)/i);
    if (!match) continue;
    const method = match[1].toLowerCase() as "spf" | "dkim" | "dmarc";
    if (!result[method]) result[method] = match[2].toLowerCase().slice(0, 16);
  }
  return Object.keys(result).length > 0 ? result : null;
}

function attachmentSize(content: Email["attachments"][number]["content"]): number {
  if (typeof content === "string") return encoder.encode(content).byteLength;
  return content.byteLength;
}

export async function buildPayload(input: {
  parsed: Email;
  envelopeFrom: string;
  envelopeTo: string;
  rawSize: number;
}): Promise<InboundPayloadV1> {
  const { parsed } = input;
  const to = input.envelopeTo.trim().toLowerCase();
  const from = firstMailbox(parsed.from);
  const subject = parsed.subject ? parsed.subject.slice(0, MAX_SUBJECT_CHARS) : null;
  const date = normalizeDate(parsed.date);
  const text = parsed.text ? truncateUtf8(parsed.text, MAX_TEXT_BYTES) : null;
  const html = parsed.html ? truncateUtf8(parsed.html, MAX_HTML_BYTES) : null;
  const messageId = normalizeMessageId(parsed.messageId);

  return {
    version: 1,
    dedupKey: await computeDedupKey(to, {
      messageId,
      fromAddress: from?.address ?? null,
      subject,
      date,
      text: parsed.text ?? null,
      html: parsed.html ?? null,
    }),
    envelope: { from: input.envelopeFrom.slice(0, 512), to },
    messageId: parsed.messageId ? parsed.messageId.slice(0, 998) : null,
    from,
    subject,
    date,
    text: text?.value ?? null,
    html: html?.value ?? null,
    truncated: Boolean(text?.truncated || html?.truncated),
    attachments: parsed.attachments.slice(0, MAX_ATTACHMENTS).map((a) => ({
      filename: a.filename ? a.filename.slice(0, 255) : null,
      mimeType: (a.mimeType || "application/octet-stream").slice(0, 255),
      size: attachmentSize(a.content),
    })),
    rawSize: input.rawSize,
    auth: parseCloudflareAuthResults(parsed.headers),
  };
}
