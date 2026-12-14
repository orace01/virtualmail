import { z } from "zod";
import { completeLogin, peekLoginToken, VERIFY_ATTEMPTS_PER_HOUR_PER_IP } from "@/lib/auth/magic-link";
import { getCurrentSession, setSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, getClientIp, hashIp, readJson } from "@/lib/security/request";

const verifySchema = z.strictObject({
  token: z.string().max(128),
  /** `false` : simple aperçu (compte concerné), le jeton n'est pas consommé. */
  confirm: z.boolean(),
});

/**
 * Le jeton arrive dans le corps d'une requête POST (jamais dans l'URL) et n'est consommé
 * qu'après un clic de confirmation : les scanners de liens des messageries ne peuvent pas l'épuiser.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { token, confirm } = verifySchema.parse(await readJson(request, 1024));
    const db = getDb();

    const limit = await consumeRateLimit(db, `verify:ip:${hashIp(getClientIp(request))}`, VERIFY_ATTEMPTS_PER_HOUR_PER_IP, 3600);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de tentatives. Réessayez plus tard.");

    const current = await getCurrentSession(db, request);

    if (!confirm) {
      const preview = await peekLoginToken(db, token, current);
      if (!preview) return jsonError(400, "invalid_token", "Lien invalide, expiré ou déjà utilisé. Demandez un nouveau lien.");
      return json({
        email: preview.email,
        purpose: preview.purpose,
        sameBrowser: preview.sameBrowser,
        alreadySignedInAs: current?.user?.email ?? null,
      });
    }

    const { user, sessionToken } = await completeLogin(db, token, current);
    const response = json({ status: "signed_in", account: { email: user.email } });
    setSessionCookie(response, sessionToken);
    return response;
  } catch (err) {
    return handleRouteError(err, "auth:verify");
  }
}
