import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { ABUSE_CATEGORIES, createAbuseReport } from "@/lib/domain/abuse";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, getClientIp, hashIp, readJson } from "@/lib/security/request";

const reportSchema = z.strictObject({
  address: z.string().trim().min(3).max(254),
  category: z.enum(ABUSE_CATEGORIES),
  details: z.string().trim().max(2000).optional(),
  email: z.union([z.literal(""), z.string().trim().max(254).pipe(z.email())]).optional(),
});

/** Signalement d'abus, ouvert à tous (limité par IP pseudonymisée). */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = reportSchema.parse(await readJson(request, 8192));
    const db = getDb();
    const limit = await consumeRateLimit(db, `abuse:ip:${hashIp(getClientIp(request))}`, 5, 3600);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de signalements. Réessayez plus tard.");
    await createAbuseReport(db, input, await getCurrentSession(db, request));
    return json({ status: "received" }, { status: 201 });
  } catch (err) {
    return handleRouteError(err, "abuse:report");
  }
}
