import "server-only";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { apiKeys, users } from "@/lib/db/schema";
import { getActivePlan, type ActivePlan } from "@/lib/domain/plan";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { consumeRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";
import { getClientIp, hashIp, HttpError } from "@/lib/security/request";

/**
 * Clés API : `vmk_` + 256 bits aléatoires. Affichées une seule fois, seul le SHA-256 est stocké
 * (suffisant pour une valeur à haute entropie). La valeur n'est jamais journalisée.
 */
export const API_KEY_RE = /^vmk_[A-Za-z0-9_-]{43}$/;
export const MAX_ACTIVE_KEYS = 10;
const PREFIX_LENGTH = 12;
const FAILED_AUTH_PER_MINUTE = 30;

export async function createApiKey(db: Database, userId: string, name: string) {
  const key = `vmk_${randomToken(32)}`;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`keys:${userId}`}))`);
    const [{ active }] = await tx
      .select({ active: count() })
      .from(apiKeys)
      .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)));
    if (active >= MAX_ACTIVE_KEYS) {
      throw new HttpError(409, "too_many_keys", `Au plus ${MAX_ACTIVE_KEYS} clés actives. Révoquez-en une.`);
    }
    const [row] = await tx
      .insert(apiKeys)
      .values({ userId, name, prefix: key.slice(0, PREFIX_LENGTH), keyHash: sha256Hex(key) })
      .returning();
    return { id: row.id, name: row.name, prefix: row.prefix, createdAt: row.createdAt.toISOString(), key };
  });
}

export async function listApiKeys(db: Database, userId: string) {
  const rows = await db
    .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, createdAt: apiKeys.createdAt, lastUsedAt: apiKeys.lastUsedAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
  return rows.map((k) => ({ ...k, createdAt: k.createdAt.toISOString(), lastUsedAt: k.lastUsedAt?.toISOString() ?? null }));
}

export async function revokeApiKey(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  return rows.length > 0;
}

export interface ApiAuth {
  userId: string;
  plan: ActivePlan;
  /** En-têtes de limite de débit à renvoyer. */
  headers: Record<string, string>;
}

/** Authentifie `x-api-key`, exige une offre ouvrant l'API et applique la limite par clé. */
export async function authenticateApiKey(db: Database, request: Request, now = new Date()): Promise<ApiAuth> {
  const value = request.headers.get("x-api-key")?.trim();
  if (!value) throw new HttpError(401, "missing_api_key", "En-tête x-api-key absent.");

  const reject = async (): Promise<never> => {
    const attempts = await consumeRateLimit(db, `api:authfail:ip:${hashIp(getClientIp(request))}`, FAILED_AUTH_PER_MINUTE, 60, now);
    if (!attempts.allowed) throw new HttpError(429, "rate_limited", "Trop de requêtes.", rateLimitHeaders(attempts));
    throw new HttpError(401, "invalid_api_key", "Clé API invalide ou révoquée.");
  };
  if (!API_KEY_RE.test(value)) return reject();

  const [row] = await db
    .select({ key: apiKeys, status: users.status })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.keyHash, sha256Hex(value)), isNull(apiKeys.revokedAt)))
    .limit(1);
  if (!row) return reject();
  if (row.status !== "active") throw new HttpError(403, "account_suspended", "Ce compte est suspendu.");

  const plan = await getActivePlan(db, { kind: "user", userId: row.key.userId }, now);
  if (!plan.limits.apiAccess) throw new HttpError(403, "plan_required", "Une offre Pro active est requise pour utiliser l'API.");

  const limit = await consumeRateLimit(db, `api:key:${row.key.id}`, plan.limits.apiRequestsPerMinute, 60, now);
  const headers = rateLimitHeaders(limit);
  if (!limit.allowed) throw new HttpError(429, "rate_limited", "Limite de requêtes atteinte.", headers);

  if (!row.key.lastUsedAt || now.getTime() - row.key.lastUsedAt.getTime() > 60_000) {
    await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.key.id));
  }
  return { userId: row.key.userId, plan, headers };
}
