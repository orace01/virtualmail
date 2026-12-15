import { apiRoute, requireInboxByAddress } from "@/lib/api/v1";
import { UUID_RE } from "@/lib/domain/inboxes";
import { getMessage, toMessageDetail } from "@/lib/domain/messages";
import { json, jsonError } from "@/lib/http";

/** Contenu d'un message : texte, HTML assaini, codes et liens repérés. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/inbox/[address]/messages/[messageId]">) {
  return apiRoute(request, "v1:messages:get", async (api) => {
    const { address, messageId } = await ctx.params;
    const inbox = await requireInboxByAddress(api, address);
    const message = UUID_RE.test(messageId) ? await getMessage(api.db, inbox, messageId) : null;
    if (!message) return jsonError(404, "message_not_found", "Message introuvable.");
    return json(toMessageDetail(message));
  });
}
