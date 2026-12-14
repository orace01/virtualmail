/**
 * Paiements, avec un faux Mepaye en mémoire : aucun appel réseau, aucun paiement réel.
 * Les clés et secrets utilisés ici sont factices.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as verifyRoute } from "@/app/api/auth/verify/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { GET as statusRoute } from "@/app/api/checkout/[reference]/route";
import { POST as cronRoute } from "@/app/api/cron/check-payments/route";
import { POST as webhookRoute } from "@/app/api/webhooks/mepaye/route";
import { resetEnvCache } from "@/lib/config/env";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { getActivePlan } from "@/lib/domain/plan";
import { testOutbox } from "@/lib/resend";
import { hmacSha256Hex } from "@/lib/security/crypto";
import { uniq } from "./helpers/db";
import { ctx, ensureDomain, newAnonSession, newUserSession, req, tokenFromSetCookie } from "./helpers/http";

const WEBHOOK_SECRET = "test-mepaye-webhook-secret";
const CRON = "test-cron-secret-000000000000000000000000";
const DOMAIN = `pay-${uniq()}.test`;
const PASS = `pass_${uniq()}`;
const PRO = `pro_${uniq()}`;
const INACTIVE = `off_${uniq()}`;
const DAY = 86400;

interface FakePayment {
  id: string;
  externalReference: string;
  amount: number;
  currency: string;
  test: boolean;
  payment_status: string;
}

const fake = {
  payments: new Map<string, FakePayment>(),
  requests: [] as { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }[],
  failWith: null as { status: number; code: string } | null,
  paymentUrlHost: "pay.mepaye.com",
};

async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = String(input);
  const method = init.method ?? "GET";
  const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  fake.requests.push({ url, method, headers: init.headers as Record<string, string>, body });
  if (!url.startsWith("https://mepaye.com/api/v1/payments")) throw new Error(`Appel inattendu : ${url}`);
  if (fake.failWith) {
    return Response.json({ error: { code: fake.failWith.code, message: "x" } }, { status: fake.failWith.status });
  }
  if (method === "POST") {
    const payment: FakePayment = {
      id: `cm${uniq()}${uniq()}`,
      externalReference: body!.externalReference as string,
      amount: body!.amount as number,
      currency: body!.currency as string,
      test: true,
      payment_status: "pending",
    };
    fake.payments.set(payment.id, payment);
    return Response.json({ ...payment, status: "pending", payment_url: `https://${fake.paymentUrlHost}/checkout/${payment.id}` });
  }
  const payment = fake.payments.get(url.split("/").pop()!);
  if (!payment) return Response.json({ error: { code: "payment_not_found", message: "x" } }, { status: 404 });
  return Response.json({ ...payment, status: payment.payment_status.toUpperCase() });
}

beforeAll(async () => {
  await ensureDomain(DOMAIN);
  await getDb()
    .insert(s.products)
    .values([
      { code: PASS, name: "Pass test", tier: "pass", durationSeconds: DAY, priceMinor: 500, isActive: true },
      { code: PRO, name: "Pro test", tier: "pro", durationSeconds: 30 * DAY, priceMinor: 900, isActive: true },
      { code: INACTIVE, name: "Pass coupé", tier: "pass", durationSeconds: DAY, priceMinor: 500, isActive: false },
    ]);
});

beforeEach(() => {
  vi.stubEnv("MEPAYE_API_KEY", "mp_test_factice");
  resetEnvCache();
  vi.stubGlobal("fetch", fakeFetch);
  fake.requests = [];
  fake.failWith = null;
  fake.paymentUrlHost = "pay.mepaye.com";
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetEnvCache();
});

async function checkout(opts: { token?: string | null; productCode?: string; email?: string | null; waiver?: unknown } = {}) {
  const email = opts.email === undefined ? `achat-${uniq()}@exemple.test` : opts.email;
  const res = await checkoutRoute(
    req("/api/checkout", {
      method: "POST",
      token: opts.token,
      json: { productCode: opts.productCode ?? PASS, waiver: opts.waiver ?? true, ...(email ? { email } : {}) },
    }),
  );
  return { res, body: await res.json(), email, session: tokenFromSetCookie(res) ?? opts.token ?? null };
}

async function transactionByRef(reference: string) {
  const [row] = await getDb().select().from(s.transactions).where(eq(s.transactions.externalReference, reference));
  return row;
}

const entitlementsOf = (transactionId: string) =>
  getDb().select().from(s.entitlements).where(eq(s.entitlements.sourceTransactionId, transactionId));

/** Achat prêt à être payé. */
async function startPurchase(opts: Parameters<typeof checkout>[0] = {}) {
  const started = await checkout(opts);
  expect(started.res.status).toBe(201);
  const transaction = await transactionByRef(started.body.reference);
  const payment = fake.payments.get(transaction.providerPaymentId!)!;
  return { ...started, transaction, payment };
}

async function status(reference: string, token: string | null) {
  const res = await statusRoute(req(`/api/checkout/${reference}`, { token }), ctx({ reference }));
  return { res, body: await res.json() };
}

/** Comme la page de retour, mais sans attendre l'intervalle minimal entre deux relectures. */
async function returnPage(reference: string, token: string | null) {
  await getDb().update(s.transactions).set({ lastCheckedAt: null }).where(eq(s.transactions.externalReference, reference));
  return status(reference, token);
}

function webhook(payment: FakePayment, opts: { delivery?: string; signature?: string; event?: string } = {}) {
  const raw = JSON.stringify({
    event: opts.event ?? "payment.succeeded",
    data: { id: payment.id, externalReference: payment.externalReference, status: "PAID", test: payment.test },
  });
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-mepaye-signature": opts.signature ?? `sha256=${hmacSha256Hex(WEBHOOK_SECRET, raw)}`,
  };
  if (opts.delivery !== "") headers["x-mepaye-delivery"] = opts.delivery ?? `dlv-${uniq()}`;
  return webhookRoute(req("/api/webhooks/mepaye", { method: "POST", body: raw, headers, origin: null }));
}

const cron = (secret = CRON) =>
  cronRoute(req("/api/cron/check-payments", { method: "POST", headers: { authorization: `Bearer ${secret}` }, origin: null }));

describe("création d'un paiement", () => {
  it("prend le prix en base, envoie la clé d'idempotence et n'active rien", async () => {
    const { body, transaction, email } = await startPurchase();
    expect(body.paymentUrl).toMatch(/^https:\/\/pay\.mepaye\.com\/checkout\//);
    const sent = fake.requests[0];
    expect(sent.method).toBe("POST");
    expect(sent.headers.Authorization).toBe("Bearer mp_test_factice");
    expect(sent.headers["Idempotency-Key"]).toBe(transaction.idempotencyKey);
    expect(sent.body).toMatchObject({
      amount: 500,
      currency: "EUR",
      externalReference: body.reference,
      success_url: `http://localhost:3000/paiement/retour?ref=${body.reference}`,
      buyer: { email },
    });
    expect(transaction).toMatchObject({ status: "pending", isTest: true, amountMinor: 500 });
    expect(transaction.withdrawalWaiverAt).toBeInstanceOf(Date);
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
  });

  it("refuse : offre coupée ou inconnue, sans renonciation, sans e-mail, e-mail temporaire, Pro sans compte, montant imposé", async () => {
    expect((await checkout({ productCode: INACTIVE })).res.status).toBe(404);
    expect((await checkout({ productCode: "inconnu" })).res.status).toBe(404);
    expect((await checkout({ waiver: false })).res.status).toBe(422);
    expect((await checkout({ email: null })).res.status).toBe(422);
    expect((await checkout({ email: `x@${DOMAIN}` })).res.status).toBe(422);
    expect((await checkout({ productCode: PRO })).res.status).toBe(401);
    const forged = await checkoutRoute(
      req("/api/checkout", { method: "POST", json: { productCode: PASS, waiver: true, email: "a@exemple.test", amount: 1 } }),
    );
    expect(forged.status).toBe(422);
    expect(fake.requests).toHaveLength(0);
  });

  it("échoue proprement sans configuration Mepaye, sans créer de transaction", async () => {
    vi.stubEnv("MEPAYE_API_KEY", "");
    resetEnvCache();
    const email = `sans-cle-${uniq()}@exemple.test`;
    expect((await checkout({ email })).res.status).toBe(503);
    expect(await getDb().select().from(s.transactions).where(eq(s.transactions.buyerEmail, email))).toHaveLength(0);
  });

  it("refuse une clé réelle hors production", async () => {
    vi.stubEnv("MEPAYE_API_KEY", "mp_live_factice");
    resetEnvCache();
    expect((await checkout()).res.status).toBe(502);
    expect(fake.requests).toHaveLength(0);
  });

  it("marque l'échec si Mepaye refuse ou renvoie une adresse de paiement inattendue", async () => {
    fake.failWith = { status: 422, code: "currency_mismatch" };
    const refused = await checkout();
    expect(refused.res.status).toBe(502);
    expect(refused.body.error.code).toBe("payment_unavailable");

    fake.failWith = null;
    fake.paymentUrlHost = "pay.mepaye.com.pirate.example";
    const forged = await checkout();
    expect(forged.res.status).toBe(502);
    expect(forged.body.paymentUrl).toBeUndefined();
    const [row] = await getDb().select().from(s.transactions).where(eq(s.transactions.buyerEmail, forged.email!));
    expect(row.status).toBe("failed");
  });
});

describe("activation", () => {
  it("le retour du navigateur n'active rien tant que Mepaye n'a pas confirmé, puis une seule fois", async () => {
    const { body, session, transaction, payment, email } = await startPurchase();
    const before = await returnPage(body.reference, session);
    expect(before.body.status).toBe("pending");
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);

    payment.payment_status = "paid";
    const mails = testOutbox.length;
    expect((await returnPage(body.reference, session)).body.status).toBe("paid");
    await returnPage(body.reference, session);
    await cron();
    expect(await entitlementsOf(transaction.id)).toHaveLength(1);
    expect(testOutbox.slice(mails).filter((m) => m.to === email)).toHaveLength(1);

    const [row] = await entitlementsOf(transaction.id);
    expect(row.ownerSessionId).toBe(transaction.ownerSessionId);
    expect((await getActivePlan(getDb(), { kind: "session", sessionId: transaction.ownerSessionId! })).tier).toBe("pass");
  });

  it("un autre visiteur ne voit pas l'achat", async () => {
    const { body } = await startPurchase();
    const other = await newAnonSession();
    expect((await status(body.reference, other.token)).res.status).toBe(404);
    expect((await status(body.reference, null)).res.status).toBe(401);
  });

  it.each([
    ["montant", { amount: 100 }],
    ["devise", { currency: "XOF" }],
    ["référence", { externalReference: "VM-autre" }],
    ["mode réel avec une clé de test", { test: false }],
  ])("n'active pas si %s ne concorde pas", async (_label, change) => {
    const { body, session, transaction, payment } = await startPurchase();
    Object.assign(payment, change, { payment_status: "paid" });
    expect((await returnPage(body.reference, session)).body.status).toBe("pending");
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
  });

  it("un statut inconnu est traité comme en attente", async () => {
    const { body, session, transaction, payment } = await startPurchase();
    payment.payment_status = "quelque_chose_de_neuf";
    expect((await returnPage(body.reference, session)).body.status).toBe("pending");
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
  });

  it("un échec n'active rien", async () => {
    const { body, session, transaction, payment } = await startPurchase();
    payment.payment_status = "failed";
    expect((await returnPage(body.reference, session)).body.status).toBe("failed");
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
  });

  it("deux pass s'enchaînent au lieu de se chevaucher ; un remboursement retire le droit", async () => {
    const first = await startPurchase();
    first.payment.payment_status = "paid";
    await returnPage(first.body.reference, first.session);
    const second = await startPurchase({ token: first.session });
    second.payment.payment_status = "paid";
    await returnPage(second.body.reference, first.session);

    const [a] = await entitlementsOf(first.transaction.id);
    const [b] = await entitlementsOf(second.transaction.id);
    expect(b.startsAt.getTime()).toBe(a.endsAt.getTime());

    second.payment.payment_status = "refunded";
    expect((await webhook(second.payment)).status).toBe(200);
    const [revoked] = await entitlementsOf(second.transaction.id);
    expect(revoked.status).toBe("revoked");
    expect((await transactionByRef(second.body.reference)).status).toBe("refunded");
  });
});

describe("webhook Mepaye", () => {
  it("refuse une signature absente ou fausse et une livraison sans identifiant", async () => {
    const { payment, transaction } = await startPurchase();
    payment.payment_status = "paid";
    expect((await webhook(payment, { signature: "sha256=00" })).status).toBe(401);
    expect((await webhook(payment, { signature: "" })).status).toBe(401);
    expect((await webhook(payment, { delivery: "" })).status).toBe(400);
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
  });

  it("ne croit pas le contenu : seul le GET active", async () => {
    const { payment, transaction } = await startPurchase();
    expect((await webhook(payment)).status).toBe(200);
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
    payment.payment_status = "paid";
    expect((await webhook(payment)).status).toBe(200);
    expect(await entitlementsOf(transaction.id)).toHaveLength(1);
  });

  it("dédoublonne les livraisons et reste idempotent", async () => {
    const { payment, transaction } = await startPurchase();
    payment.payment_status = "paid";
    const delivery = `dlv-${uniq()}`;
    expect((await (await webhook(payment, { delivery })).json()).status).toBe("ok");
    expect((await (await webhook(payment, { delivery })).json()).status).toBe("duplicate");
    await Promise.all([webhook(payment), webhook(payment), webhook(payment)]);
    expect(await entitlementsOf(transaction.id)).toHaveLength(1);
  });

  it("demande un nouvel envoi si la vérification échoue, puis traite la même livraison", async () => {
    const { payment, transaction } = await startPurchase();
    payment.payment_status = "paid";
    const delivery = `dlv-${uniq()}`;
    fake.failWith = { status: 429, code: "rate_limit_exceeded" };
    expect((await webhook(payment, { delivery })).status).toBe(503);
    fake.failWith = null;
    expect((await webhook(payment, { delivery })).status).toBe(200);
    expect(await entitlementsOf(transaction.id)).toHaveLength(1);
  });

  it("accuse réception d'un paiement qui n'est pas le nôtre", async () => {
    const res = await webhook({ id: "inconnu", externalReference: "AUTRE-1", amount: 1, currency: "EUR", test: true, payment_status: "paid" });
    expect(res.status).toBe(200);
  });
});

describe("cron de vérification", () => {
  it("exige le secret", async () => {
    expect((await cron("mauvais")).status).toBe(401);
  });

  it("active un paiement dont le webhook est perdu et abandonne les créations sans paiement", async () => {
    const { payment, transaction } = await startPurchase();
    payment.payment_status = "paid";
    const [orphan] = await getDb()
      .insert(s.transactions)
      .values({
        productCode: PASS,
        amountMinor: 500,
        currency: "EUR",
        externalReference: `VM-${uniq()}`,
        withdrawalWaiverAt: new Date(),
        createdAt: new Date(Date.now() - 2 * 3600_000),
      })
      .returning();
    expect((await cron()).status).toBe(200);
    expect(await entitlementsOf(transaction.id)).toHaveLength(1);
    const [after] = await getDb().select().from(s.transactions).where(eq(s.transactions.id, orphan.id));
    expect(after.status).toBe("failed");
  });
});

describe("récupération d'un achat par e-mail", () => {
  function claimToken(email: string) {
    const mail = testOutbox.filter((m) => m.to === email).at(-1)!;
    return mail.text.match(/#token=([A-Za-z0-9_-]{43})/)![1];
  }

  const confirm = (token: string, session: string | null = null) =>
    verifyRoute(req("/api/auth/verify", { method: "POST", token: session, json: { token, confirm: true } }));

  async function paid() {
    const purchase = await startPurchase();
    purchase.payment.payment_status = "paid";
    await returnPage(purchase.body.reference, purchase.session);
    return purchase;
  }

  it("rattache l'achat au compte depuis un autre appareil, sans prolonger la période", async () => {
    const { transaction, email } = await paid();
    const [before] = await entitlementsOf(transaction.id);
    expect((await confirm(claimToken(email!))).status).toBe(200);
    const [user] = await getDb().select().from(s.users).where(eq(s.users.email, email!));
    const [after] = await entitlementsOf(transaction.id);
    expect(after.ownerUserId).toBe(user.id);
    expect(after.ownerSessionId).toBeNull();
    expect(after.endsAt).toEqual(before.endsAt);
  });

  it("recrée le droit perdu avec la session d'achat sur sa période d'origine", async () => {
    const { transaction, email } = await paid();
    const [before] = await entitlementsOf(transaction.id);
    await getDb().delete(s.sessions).where(eq(s.sessions.id, transaction.ownerSessionId!));
    expect(await entitlementsOf(transaction.id)).toHaveLength(0);
    expect((await confirm(claimToken(email!))).status).toBe(200);
    const [after] = await entitlementsOf(transaction.id);
    expect(after.endsAt).toEqual(before.endsAt);
  });

  it("ne fait pas perdre un pass anonyme en se connectant avec un lien venu d'ailleurs", async () => {
    const holder = await paid();
    const other = await newUserSession();
    const before = testOutbox.length;
    const { POST: loginRoute } = await import("@/app/api/auth/login/route");
    await loginRoute(req("/api/auth/login", { method: "POST", json: { email: other.user.email } }));
    const token = claimToken(testOutbox[before].to);
    const res = await confirm(token, holder.session);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("purchase_would_be_lost");
    // Le lien reste utilisable ailleurs.
    expect((await confirm(token)).status).toBe(200);
  });
});
