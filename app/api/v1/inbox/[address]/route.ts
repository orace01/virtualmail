import { NextResponse } from "next/server";
import { apiRoute, requireInboxByAddress } from "@/lib/api/v1";
import { deleteOwnedInbox } from "@/lib/domain/inboxes";

/** Supprime immédiatement l'adresse et ses messages. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/inbox/[address]">) {
  return apiRoute(request, "v1:inbox:delete", async (api) => {
    const inbox = await requireInboxByAddress(api, (await ctx.params).address);
    await deleteOwnedInbox(api.db, api.owner, inbox.id);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  });
}
