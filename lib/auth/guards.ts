import "server-only";
import type { Database } from "@/lib/db/client";
import { HttpError } from "@/lib/security/request";
import { assertActive, getCurrentSession, type CurrentSession } from "./session";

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
