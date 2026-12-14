/**
 * SIMULATEUR D'E-MAIL ENTRANT — DÉVELOPPEMENT UNIQUEMENT.
 *
 * Double protection :
 * 1. Ce fichier n'est une route que si `pageExtensions` contient "dev.ts", ce qui n'est le cas
 *    qu'avec `next dev` (voir next.config.ts) : il n'existe pas dans le build de production.
 * 2. Garde à l'exécution : 404 si NODE_ENV n'est pas "development".
 */
import { z } from "zod";
import { requireSession } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { UUID_RE, getOwnedInbox } from "@/lib/domain/inboxes";
import { ingestInboundMessage } from "@/lib/domain/messages";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { SIMULATION_PRESETS, buildSimulatedPayload } from "@/lib/inbound/simulated";
import { assertSameOrigin, readJson } from "@/lib/security/request";

const schema = z.strictObject({
  inboxId: z.string().regex(UUID_RE),
  preset: z.enum(SIMULATION_PRESETS).default("code"),
});

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return jsonError(404, "not_found", "Introuvable.");
  }
  try {
    assertSameOrigin(request);
    const input = schema.parse(await readJson(request, 1024));
    const db = getDb();
    const current = await requireSession(db, request);
    const inbox = await getOwnedInbox(db, current.owner, { id: input.inboxId });
    if (!inbox) return jsonError(404, "not_found", "Boîte introuvable.");
    const result = await ingestInboundMessage(db, buildSimulatedPayload(inbox.address, input.preset));
    return json({ status: result.outcome });
  } catch (err) {
    return handleRouteError(err, "dev/simulate");
  }
}
