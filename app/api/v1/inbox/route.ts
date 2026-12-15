import { z } from "zod";
import { apiRoute } from "@/lib/api/v1";
import { CREATE_INBOX_ERRORS, createInbox } from "@/lib/domain/inboxes";
import { json, jsonError } from "@/lib/http";
import { readJson } from "@/lib/security/request";

const createSchema = z.strictObject({
  domain: z.string().trim().max(253).optional(),
  localPart: z.string().trim().max(64).optional(),
});

/** Crée une adresse temporaire rattachée au compte de la clé. */
export async function POST(request: Request) {
  return apiRoute(request, "v1:inbox:create", async ({ db, owner, plan }) => {
    const input = createSchema.parse(await readJson(request, 4096, { allowEmpty: true }));
    const result = await createInbox(db, {
      owner,
      plan,
      source: "api",
      ipHash: null,
      domain: input.domain || undefined,
      localPart: input.localPart || undefined,
    });
    if (!result.ok) {
      const { status, message } = CREATE_INBOX_ERRORS[result.error];
      return jsonError(status, result.error, message);
    }
    const { address, createdAt, expiresAt } = result.inbox;
    return json({ address, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() }, { status: 201 });
  });
}
