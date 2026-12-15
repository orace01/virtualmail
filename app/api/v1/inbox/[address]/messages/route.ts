import { apiRoute, requireInboxByAddress } from "@/lib/api/v1";
import { listMessages } from "@/lib/domain/messages";
import { json } from "@/lib/http";

/** Messages reçus, du plus récent au plus ancien (50 au plus). */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/inbox/[address]/messages">) {
  return apiRoute(request, "v1:messages:list", async (api) => {
    const inbox = await requireInboxByAddress(api, (await ctx.params).address);
    return json({
      address: inbox.address,
      expiresAt: inbox.expiresAt.toISOString(),
      messages: await listMessages(api.db, inbox),
    });
  });
}
