import { z } from "zod";
import { createApiKey, listApiKeys } from "@/lib/auth/api-key";
import { requireUser } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { getActivePlan } from "@/lib/domain/plan";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, readJson } from "@/lib/security/request";

const createSchema = z.strictObject({ name: z.string().trim().min(1).max(60) });

export async function GET(request: Request) {
  try {
    const db = getDb();
    const { user } = await requireUser(db, request);
    return json({ keys: await listApiKeys(db, user.id) });
  } catch (err) {
    return handleRouteError(err, "account:keys:list");
  }
}

/** La valeur de la clé n'apparaît que dans cette réponse. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const db = getDb();
    const { user, owner } = await requireUser(db, request);
    const { name } = createSchema.parse(await readJson(request, 1024));
    const plan = await getActivePlan(db, owner);
    if (!plan.limits.apiAccess) return jsonError(403, "plan_required", "Une offre Pro active est requise pour créer une clé.");
    const limit = await consumeRateLimit(db, `keys:create:${user.id}`, 20, 3600);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de créations de clés. Réessayez plus tard.");
    const created = await createApiKey(db, user.id, name);
    logEvent("info", "api_key_created", { userId: user.id, keyId: created.id });
    return json(created, { status: 201 });
  } catch (err) {
    return handleRouteError(err, "account:keys:create");
  }
}
