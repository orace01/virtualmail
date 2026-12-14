import "server-only";
import { and, desc, eq, gt, lte, sql } from "drizzle-orm";
import type { Owner } from "@/lib/auth/session";
import { PLAN_LIMITS, type PlanLimits, type PlanTier } from "@/lib/config/plans";
import type { Database } from "@/lib/db/client";
import { entitlements } from "@/lib/db/schema";

export interface ActivePlan {
  tier: PlanTier;
  limits: PlanLimits;
  /** Fin du droit payant actif (null pour le gratuit). */
  endsAt: Date | null;
}

export const FREE_PLAN: ActivePlan = { tier: "free", limits: PLAN_LIMITS.free, endsAt: null };

export const TIER_LABELS: Record<PlanTier, string> = { free: "Gratuit", pass: "Pass", pro: "Pro" };

export function ownerCondition(owner: Owner) {
  return owner.kind === "user"
    ? eq(entitlements.ownerUserId, owner.userId)
    : eq(entitlements.ownerSessionId, owner.sessionId);
}

/** Offre active : le droit payant de plus haut niveau en cours (Pro > Pass), sinon le gratuit. */
export async function getActivePlan(db: Database, owner: Owner, now = new Date()): Promise<ActivePlan> {
  const rows = await db
    .select({ tier: entitlements.tier, endsAt: entitlements.endsAt })
    .from(entitlements)
    .where(
      and(
        ownerCondition(owner),
        eq(entitlements.status, "active"),
        lte(entitlements.startsAt, now),
        gt(entitlements.endsAt, now),
      ),
    )
    .orderBy(sql`CASE ${entitlements.tier} WHEN 'pro' THEN 2 WHEN 'pass' THEN 1 ELSE 0 END DESC`, desc(entitlements.endsAt))
    .limit(1);
  const row = rows[0];
  if (!row) return FREE_PLAN;
  return { tier: row.tier, limits: PLAN_LIMITS[row.tier], endsAt: row.endsAt };
}

/**
 * Expiration d'une nouvelle boîte : durée de l'offre, plafonnée par la fin du droit payant,
 * sans jamais descendre sous la durée du gratuit.
 */
export function computeInboxExpiry(plan: ActivePlan, now: Date): Date {
  let expires = now.getTime() + plan.limits.inboxTtlSeconds * 1000;
  if (plan.endsAt) expires = Math.min(expires, plan.endsAt.getTime());
  const freeFloor = now.getTime() + PLAN_LIMITS.free.inboxTtlSeconds * 1000;
  return new Date(Math.max(expires, freeFloor));
}
