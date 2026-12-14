import { requireSession } from "@/lib/auth/guards";
import { ownerKey } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { UUID_RE, getOwnedInbox } from "@/lib/domain/inboxes";
import { MESSAGE_READS_PER_MINUTE, getMessage, toMessageDetail } from "@/lib/domain/messages";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

/** Détail d'un message (le marque comme lu). */
export async function GET(request: Request, ctx: RouteContext<"/api/inbox/[id]/messages/[messageId]">) {
  try {
    const { id, messageId } = await ctx.params;
    const db = getDb();
    const current = await requireSession(db, request);

    const limit = await consumeRateLimit(db, `read:${ownerKey(current.owner)}`, MESSAGE_READS_PER_MINUTE, 60);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de requêtes.", rateLimitHeaders(limit));

    const inbox = UUID_RE.test(id) ? await getOwnedInbox(db, current.owner, { id }) : null;
    const message = inbox && UUID_RE.test(messageId) ? await getMessage(db, inbox, messageId) : null;
    if (!message) return jsonError(404, "not_found", "Message introuvable.");
    return json({ message: toMessageDetail(message) });
  } catch (err) {
    return handleRouteError(err, "inbox:message");
  }
}
