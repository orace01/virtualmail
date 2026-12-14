import "server-only";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { NextResponse } from "next/server";
import { getEnv } from "@/lib/config/env";
import type { Database } from "@/lib/db/client";
import { sessions, users, type Session, type User } from "@/lib/db/schema";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { HttpError, parseCookies } from "@/lib/security/request";

export const SESSION_TTL_SECONDS = 30 * 24 * 3600;
const REFRESH_AFTER_MS = 24 * 3600 * 1000;

export type Owner = { kind: "session"; sessionId: string } | { kind: "user"; userId: string };

export interface CurrentSession {
  session: Session;
  user: User | null;
  owner: Owner;
}

function secureCookies(): boolean {
  return getEnv().APP_URL.startsWith("https://");
}

/** `__Host-` impose Secure, Path=/ et l'absence de Domain : réservé au HTTPS. */
export function sessionCookieName(): string {
  return secureCookies() ? "__Host-vm_session" : "vm_session";
}

export function ownerOf(session: Session): Owner {
  return session.userId ? { kind: "user", userId: session.userId } : { kind: "session", sessionId: session.id };
}

export function ownerKey(owner: Owner): string {
  return owner.kind === "user" ? `u:${owner.userId}` : `s:${owner.sessionId}`;
}

/** Session valide associée au cookie de la requête, ou null. Prolonge la session au plus une fois par jour. */
export async function getCurrentSession(db: Database, request: Request, now = new Date()): Promise<CurrentSession | null> {
  const token = parseCookies(request.headers.get("cookie")).get(sessionCookieName());
  if (!token || token.length < 32 || token.length > 128) return null;

  const rows = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .leftJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256Hex(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  if (now.getTime() - row.session.lastSeenAt.getTime() > REFRESH_AFTER_MS) {
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
    await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.id, row.session.id));
    row.session.lastSeenAt = now;
    row.session.expiresAt = expiresAt;
  }
  return { session: row.session, user: row.user, owner: ownerOf(row.session) };
}

/** Refuse l'accès d'un compte suspendu. */
export function assertActive(current: CurrentSession): void {
  if (current.user && current.user.status !== "active") {
    throw new HttpError(403, "account_suspended", "Ce compte est suspendu.");
  }
}

export async function createSession(
  db: Database,
  userId: string | null,
  now = new Date(),
): Promise<{ session: Session; token: string }> {
  const token = randomToken(32);
  const [session] = await db
    .insert(sessions)
    .values({
      tokenHash: sha256Hex(token),
      userId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
    })
    .returning();
  return { session, token };
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(sessionCookieName(), "", {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
