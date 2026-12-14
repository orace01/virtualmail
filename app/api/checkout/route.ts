import { z } from "zod";
import { getOrCreateSession } from "@/lib/auth/guards";
import { setSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { createCheckout } from "@/lib/domain/payments";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, getClientIp, hashIp, HttpError, readJson } from "@/lib/security/request";

const checkoutSchema = z.strictObject({
  productCode: z.string().max(64),
  email: z.string().trim().max(254).pipe(z.email()).optional(),
  /** Renonciation expresse au droit de rétractation : obligatoire (aucun remboursement). */
  waiver: z.literal(true),
});

/** Démarre un paiement. Le navigateur ne choisit que le produit : le prix vient de la base. */
export async function POST(request: Request) {
  let newToken: string | null = null;
  try {
    assertSameOrigin(request);
    const input = checkoutSchema.parse(await readJson(request, 2048));
    const db = getDb();
    const ipHash = hashIp(getClientIp(request));

    const limit = await consumeRateLimit(db, `checkout:ip:${ipHash}`, 10, 3600);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de tentatives de paiement. Réessayez plus tard.");

    const session = await getOrCreateSession(db, request, ipHash);
    newToken = session.newToken;
    const result = await createCheckout(db, { current: session.current, productCode: input.productCode, email: input.email });

    const response = json(result, { status: 201 });
    if (newToken) setSessionCookie(response, newToken);
    return response;
  } catch (err) {
    const response = handleRouteError(err, "checkout:create");
    if (newToken && err instanceof HttpError) setSessionCookie(response, newToken);
    return response;
  }
}
