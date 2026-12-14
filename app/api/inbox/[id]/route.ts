import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { UUID_RE, deleteOwnedInbox } from "@/lib/domain/inboxes";
import { handleRouteError, jsonError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security/request";

/** Suppression immédiate d'une boîte et de ses messages. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/inbox/[id]">) {
  try {
    assertSameOrigin(request);
    const { id } = await ctx.params;
    const db = getDb();
    const current = await requireSession(db, request);
    if (!UUID_RE.test(id) || !(await deleteOwnedInbox(db, current.owner, id))) {
      return jsonError(404, "not_found", "Boîte introuvable.");
    }
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err, "inbox:delete");
  }
}
