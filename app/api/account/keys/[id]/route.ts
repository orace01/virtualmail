import { NextResponse } from "next/server";
import { revokeApiKey } from "@/lib/auth/api-key";
import { requireUser } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { UUID_RE } from "@/lib/domain/inboxes";
import { handleRouteError, jsonError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security/request";

/** Révocation immédiate et définitive. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/account/keys/[id]">) {
  try {
    assertSameOrigin(request);
    const db = getDb();
    const { user } = await requireUser(db, request);
    const { id } = await ctx.params;
    if (!UUID_RE.test(id) || !(await revokeApiKey(db, user.id, id))) return jsonError(404, "not_found", "Clé introuvable.");
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err, "account:keys:revoke");
  }
}
