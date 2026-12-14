import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
}

/**
 * Compteur à fenêtre fixe stocké dans PostgreSQL (atomique : INSERT … ON CONFLICT DO UPDATE).
 * `bucket` ne doit contenir que des identifiants pseudonymisés (jamais d'IP ou d'e-mail en clair).
 */
export async function consumeRateLimit(
  db: Database,
  bucket: string,
  limit: number,
  windowSeconds: number,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const resetAt = new Date(windowStart.getTime() + windowMs);

  const result = await db.execute<{ count: number }>(sql`
    INSERT INTO rate_limits (bucket, window_start, count)
    VALUES (${bucket}, ${windowStart.toISOString()}::timestamptz, 1)
    ON CONFLICT (bucket, window_start) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count
  `);
  const count = Number(result.rows[0]?.count ?? limit + 1);
  return { allowed: count <= limit, limit, remaining: Math.max(0, limit - count), resetAt };
}

export function rateLimitHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(r.limit),
    "X-RateLimit-Remaining": String(r.remaining),
    "X-RateLimit-Reset": String(Math.ceil(r.resetAt.getTime() / 1000)),
    ...(r.allowed ? {} : { "Retry-After": String(Math.max(1, Math.ceil((r.resetAt.getTime() - Date.now()) / 1000))) }),
  };
}
