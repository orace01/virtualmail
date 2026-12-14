import { z } from "zod";
import {
  assertPermanentEmail,
  LOGIN_REQUESTS_PER_HOUR_PER_EMAIL,
  LOGIN_REQUESTS_PER_HOUR_PER_IP,
  normalizeEmail,
  sendLoginLink,
} from "@/lib/auth/magic-link";
import { assertActive, getCurrentSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, getClientIp, hashIdentifier, hashIp, readJson } from "@/lib/security/request";

const loginSchema = z.strictObject({
  email: z.string().trim().max(254).pipe(z.email()),
});

/**
 * Demande d'un lien de connexion. La réponse est identique que le compte existe ou non
 * (pas d'énumération des comptes). Aucun compte n'est créé avant la confirmation du lien.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { email: rawEmail } = loginSchema.parse(await readJson(request, 2048));
    const email = normalizeEmail(rawEmail);
    const db = getDb();

    const byIp = await consumeRateLimit(db, `login:ip:${hashIp(getClientIp(request))}`, LOGIN_REQUESTS_PER_HOUR_PER_IP, 3600);
    if (!byIp.allowed) return jsonError(429, "rate_limited", "Trop de demandes. Réessayez plus tard.");

    await assertPermanentEmail(db, email);

    const current = await getCurrentSession(db, request);
    if (current) assertActive(current);

    const byEmail = await consumeRateLimit(db, `login:email:${hashIdentifier("email", email)}`, LOGIN_REQUESTS_PER_HOUR_PER_EMAIL, 3600);
    // Au-delà de la limite par adresse, on répond comme d'habitude sans envoyer (pas d'indice, pas de spam).
    if (byEmail.allowed) {
      await sendLoginLink(db, email, current && !current.user ? current.session.id : null);
    }
    return json({ status: "sent", message: "Si l'adresse est valide, un lien de connexion vient d'être envoyé. Il expire dans 15 minutes." });
  } catch (err) {
    return handleRouteError(err, "auth:login");
  }
}
