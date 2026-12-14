import "server-only";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { PLAN_LIMITS } from "@/lib/config/plans";
import type { Database } from "@/lib/db/client";
import { domains, inboxes, messages, users, type Inbox, type Message } from "@/lib/db/schema";
import { detectCodes, extractLinks, htmlToText, sanitizeEmailHtml } from "@/lib/email-parser";
import { normalizeAddress, type InboundPayload } from "@/lib/inbound/schema";

export const MESSAGE_LIST_LIMIT = 50;
/** Lectures (liste + détail) par minute et par propriétaire. */
export const MESSAGE_READS_PER_MINUTE = 240;

function preview(text: string | null): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
}

function authWarning(auth: Message["authResults"]): "unverified" | "failed" | null {
  if (!auth || !auth.dmarc) return "unverified";
  return auth.dmarc === "pass" ? null : "failed";
}

export function toMessageSummary(m: Message) {
  return {
    id: m.id,
    from: { address: m.fromAddress, name: m.fromName },
    subject: m.subject,
    receivedAt: m.receivedAt.toISOString(),
    read: m.readAt !== null,
    preview: preview(m.textBody),
    /** Code probable, à vérifier par l'utilisateur. Calculé à la lecture, jamais stocké à part. */
    codes: detectCodes(m.textBody, m.subject).slice(0, 1).map((c) => c.code),
    hasHtml: m.htmlSanitized !== null,
    attachmentCount: m.attachments.length,
    senderWarning: authWarning(m.authResults),
  };
}

export function toMessageDetail(m: Message) {
  return {
    ...toMessageSummary(m),
    envelopeFrom: m.envelopeFrom,
    sentAt: m.sentAt?.toISOString() ?? null,
    text: m.textBody,
    html: m.htmlSanitized,
    codes: detectCodes(m.textBody, m.subject).map((c) => c.code),
    links: m.links,
    attachments: m.attachments,
    auth: m.authResults,
    truncated: m.truncated,
    expiresAt: m.expiresAt.toISOString(),
  };
}

export async function listMessages(db: Database, inbox: Inbox) {
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.inboxId, inbox.id))
    .orderBy(desc(messages.receivedAt))
    .limit(MESSAGE_LIST_LIMIT);
  return rows.map(toMessageSummary);
}

export async function getMessage(db: Database, inbox: Inbox, messageId: string, { markRead = true } = {}) {
  const [row] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.inboxId, inbox.id)))
    .limit(1);
  if (!row) return null;
  if (markRead && row.readAt === null) {
    const readAt = new Date();
    await db.update(messages).set({ readAt }).where(and(eq(messages.id, row.id), isNull(messages.readAt)));
    row.readAt = readAt;
  }
  return row;
}

export type IngestOutcome = "stored" | "duplicate" | "not_found" | "full";

/**
 * Enregistre un message entrant normalisé. Idempotent : un même `dedupKey` n'est stocké qu'une fois.
 * Le HTML est nettoyé AVANT stockage ; le HTML brut n'est jamais conservé.
 */
export async function ingestInboundMessage(
  db: Database,
  payload: InboundPayload,
  now = new Date(),
): Promise<{ outcome: IngestOutcome; inboxId?: string; messageId?: string }> {
  const address = normalizeAddress(payload.envelope.to);
  if (!address) return { outcome: "not_found" };

  const [target] = await db
    .select({ inbox: inboxes })
    .from(inboxes)
    .innerJoin(domains, eq(domains.id, inboxes.domainId))
    .leftJoin(users, eq(users.id, inboxes.ownerUserId))
    .where(
      and(
        eq(inboxes.address, address),
        eq(inboxes.status, "active"),
        gt(inboxes.expiresAt, now),
        eq(domains.isActive, true),
        sql`(${users.id} IS NULL OR ${users.status} = 'active')`,
      ),
    )
    .limit(1);
  if (!target) return { outcome: "not_found" };
  const inbox = target.inbox;

  const [existing] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.inboxId, inbox.id), eq(messages.dedupKey, payload.dedupKey)))
    .limit(1);
  if (existing) return { outcome: "duplicate", inboxId: inbox.id, messageId: existing.id };

  const [{ stored }] = await db.select({ stored: count() }).from(messages).where(eq(messages.inboxId, inbox.id));
  if (stored >= PLAN_LIMITS[inbox.tier].maxMessagesPerInbox) return { outcome: "full", inboxId: inbox.id };

  const sanitized = payload.html ? sanitizeEmailHtml(payload.html).html : null;
  const textBody = payload.text ?? (sanitized ? htmlToText(sanitized) : null);
  const sentAt = payload.date ? new Date(payload.date) : null;

  const inserted = await db
    .insert(messages)
    .values({
      inboxId: inbox.id,
      dedupKey: payload.dedupKey,
      envelopeFrom: payload.envelope.from,
      fromAddress: payload.from?.address ?? null,
      fromName: payload.from?.name ?? null,
      subject: payload.subject,
      sentAt: sentAt && !Number.isNaN(sentAt.getTime()) ? sentAt : null,
      receivedAt: now,
      textBody,
      htmlSanitized: sanitized && sanitized.trim() !== "" ? sanitized : null,
      truncated: payload.truncated,
      attachments: payload.attachments,
      links: extractLinks(payload.text, payload.html),
      authResults: payload.auth,
      sizeBytes: payload.rawSize,
      expiresAt: inbox.expiresAt,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });

  if (inserted.length === 0) return { outcome: "duplicate", inboxId: inbox.id };
  return { outcome: "stored", inboxId: inbox.id, messageId: inserted[0].id };
}
