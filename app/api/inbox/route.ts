import { z } from "zod";
import { assertActive, createSession, getCurrentSession, setSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { CREATE_INBOX_ERRORS, createInbox, listDomains, listInboxes } from "@/lib/domain/inboxes";
import { FREE_PLAN, TIER_LABELS, getActivePlan, type ActivePlan } from "@/lib/domain/plan";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { assertSameOrigin, getClientIp, hashIp, readJson } from "@/lib/security/request";

const createSchema = z.strictObject({
  domain: z.string().trim().max(253).optional(),
  localPart: z.string().trim().max(64).optional(),
});

function planView(plan: ActivePlan) {
  return { tier: plan.tier, label: TIER_LABELS[plan.tier], endsAt: plan.endsAt?.toISOString() ?? null, limits: plan.limits };
}

function inboxView(i: { id: string; address: string; tier: string; isCustom: boolean; createdAt: Date; expiresAt: Date }) {
  return {
    id: i.id,
    address: i.address,
    tier: i.tier,
    isCustom: i.isCustom,
    createdAt: i.createdAt.toISOString(),
    expiresAt: i.expiresAt.toISOString(),
  };
}

/** État de l'utilisateur courant : offre, boîtes actives, domaines utilisables. Ne crée jamais de session. */
export async function GET(request: Request) {
  try {
    const db = getDb();
    const current = await getCurrentSession(db, request);
    if (current) assertActive(current);
    const plan = current ? await getActivePlan(db, current.owner) : FREE_PLAN;
    const inboxes = current ? await listInboxes(db, current.owner) : [];
    return json({
      serverNow: new Date().toISOString(),
      account: current?.user ? { email: current.user.email } : null,
      plan: planView(plan),
      inboxes: inboxes.map(inboxView),
      domains: await listDomains(db, plan),
    });
  } catch (err) {
    return handleRouteError(err, "inbox:list");
  }
}

/** Création immédiate d'une boîte. Crée une session anonyme si nécessaire. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = createSchema.parse(await readJson(request, 4096, { allowEmpty: true }));
    const db = getDb();
    const ipHash = hashIp(getClientIp(request));

    let current = await getCurrentSession(db, request);
    let newToken: string | null = null;
    if (!current) {
      const limit = await consumeRateLimit(db, `session:create:ip:${ipHash}`, 20, 3600);
      if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de requêtes. Réessayez plus tard.");
      const created = await createSession(db, null);
      newToken = created.token;
      current = { session: created.session, user: null, owner: { kind: "session", sessionId: created.session.id } };
    }
    assertActive(current);

    const plan = await getActivePlan(db, current.owner);
    const result = await createInbox(db, {
      owner: current.owner,
      plan,
      source: "web",
      ipHash,
      domain: input.domain || undefined,
      localPart: input.localPart || undefined,
    });

    const response = result.ok
      ? json({ inbox: inboxView(result.inbox) }, { status: 201 })
      : jsonError(CREATE_INBOX_ERRORS[result.error].status, result.error, CREATE_INBOX_ERRORS[result.error].message);
    if (newToken) setSessionCookie(response, newToken);
    return response;
  } catch (err) {
    return handleRouteError(err, "inbox:create");
  }
}
