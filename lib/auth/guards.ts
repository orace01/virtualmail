import "server-only";
import type { Database } from "@/lib/db/client";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { HttpError } from "@/lib/security/request";
import { assertActive, createSession, getCurrentSession, type CurrentSession } from "./session";

/** Session obligatoire (401 sinon) et compte non suspendu (403). */
export async function requireSession(db: Database, request: Request): Promise<CurrentSession> {
  const current = await getCurrentSession(db, request);
  if (!current) throw new HttpError(401, "no_session", "Session absente ou expirée.");
  assertActive(current);
  return current;
}

/** Compte connecté obligatoire. */
export async function requireUser(db: Database, request: Request) {
  const current = await requireSession(db, request);
  if (!current.user) throw new HttpError(401, "login_required", "Connexion requise.");
  return { ...current, user: current.user };
}

/**
 * Session courante, ou nouvelle session anonyme (limitée par IP pseudonymisée).
 * `newToken` doit être posé en cookie sur la réponse.
 */
export async function getOrCreateSession(
  db: Database,
  request: Request,
  ipHash: string,
): Promise<{ current: CurrentSession; newToken: string | null }> {
  const existing = await getCurrentSession(db, request);
  if (existing) {
    assertActive(existing);
    return { current: existing, newToken: null };
  }
  const limit = await consumeRateLimit(db, `session:create:ip:${ipHash}`, 20, 3600);
  if (!limit.allowed) throw new HttpError(429, "rate_limited", "Trop de requêtes. Réessayez plus tard.");
  const created = await createSession(db, null);
  const current: CurrentSession = {
    session: created.session,
    user: null,
    owner: { kind: "session", sessionId: created.session.id },
  };
  return { current, newToken: created.token };
}
