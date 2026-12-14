import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { abuseReports, entitlements, loginTokens, products, sessions, transactions, users, type User } from "@/lib/db/schema";
import { getActivePlan, TIER_LABELS } from "./plan";

export async function getAccountOverview(db: Database, user: User, now = new Date()) {
  const owner = { kind: "user" as const, userId: user.id };
  const plan = await getActivePlan(db, owner, now);

  const activeEntitlements = await db
    .select({ tier: entitlements.tier, productName: products.name, startsAt: entitlements.startsAt, endsAt: entitlements.endsAt })
    .from(entitlements)
    .innerJoin(products, eq(products.code, entitlements.productCode))
    .where(and(eq(entitlements.ownerUserId, user.id), eq(entitlements.status, "active"), gt(entitlements.endsAt, now)))
    .orderBy(desc(entitlements.endsAt));

  const purchases = await db
    .select({
      reference: transactions.externalReference,
      productName: products.name,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      status: transactions.status,
      createdAt: transactions.createdAt,
      paidAt: transactions.paidAt,
    })
    .from(transactions)
    .innerJoin(products, eq(products.code, transactions.productCode))
    .where(eq(transactions.ownerUserId, user.id))
    .orderBy(desc(transactions.createdAt))
    .limit(20);

  return {
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    plan: { tier: plan.tier, label: TIER_LABELS[plan.tier], endsAt: plan.endsAt?.toISOString() ?? null, limits: plan.limits },
    entitlements: activeEntitlements.map((e) => ({ ...e, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString() })),
    purchases: purchases.map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), paidAt: p.paidAt?.toISOString() ?? null })),
  };
}

/**
 * Suppression du compte : boîtes, messages, sessions, clés API et droits sont supprimés (cascade).
 * Les transactions sont conservées sans lien avec la personne (obligations comptables à confirmer) :
 * l'e-mail de l'acheteur est effacé. Les jetons de connexion en attente sont supprimés.
 */
export async function deleteAccount(db: Database, user: Pick<User, "id" | "email">): Promise<void> {
  const userId = user.id;
  await db.transaction(async (tx) => {
    await tx.update(transactions).set({ buyerEmail: null }).where(eq(transactions.ownerUserId, userId));
    await tx.update(transactions).set({ buyerEmail: null }).where(eq(transactions.buyerEmail, user.email));
    await tx.update(abuseReports).set({ reporterEmail: null }).where(eq(abuseReports.reporterUserId, userId));
    await tx.delete(loginTokens).where(eq(loginTokens.email, user.email));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
  });
}
