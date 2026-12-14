import { NextResponse } from "next/server";
import { ownerKey } from "@/lib/auth/session";
import { requireSession } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { UUID_RE, getOwnedInbox } from "@/lib/domain/inboxes";
import { MESSAGE_READS_PER_MINUTE, listMessages } from "@/lib/domain/messages";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { sha256Hex } from "@/lib/security/crypto";
import { consumeRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

/** Liste des messages (interrogée périodiquement par l'interface). Réponse 304 si rien n'a changé. */
export async function GET(request: Request, ctx: RouteContext<"/api/inbox/[id]/messages">) {
  try {
    const { id } = await ctx.params;
    const db = getDb();
    const current = await requireSession(db, request);

    const limit = await consumeRateLimit(db, `read:${ownerKey(current.owner)}`, MESSAGE_READS_PER_MINUTE, 60);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de requêtes.", rateLimitHeaders(limit));

    const inbox = UUID_RE.test(id) ? await getOwnedInbox(db, current.owner, { id }) : null;
    if (!inbox) return jsonError(404, "not_found", "Boîte introuvable ou expirée.");

    const messages = await listMessages(db, inbox);
    const etag = `"${sha256Hex(JSON.stringify([inbox.expiresAt, messages.map((m) => [m.id, m.read])])).slice(0, 32)}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-store" } });
    }
    return json(
      { inbox: { id: inbox.id, address: inbox.address, expiresAt: inbox.expiresAt.toISOString() }, messages },
      { headers: { ETag: etag } },
    );
  } catch (err) {
    return handleRouteError(err, "inbox:messages");
  }
}
