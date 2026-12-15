import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { GET as listKeys, POST as createKey } from "@/app/api/account/keys/route";
import { DELETE as revokeKey } from "@/app/api/account/keys/[id]/route";
import { POST as createInbox } from "@/app/api/v1/inbox/route";
import { DELETE as deleteInbox } from "@/app/api/v1/inbox/[address]/route";
import { GET as listMessages } from "@/app/api/v1/inbox/[address]/messages/route";
import { GET as getMessage } from "@/app/api/v1/inbox/[address]/messages/[messageId]/route";
import { POST as inbound } from "@/app/api/webhooks/inbound/route";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { buildSimulatedPayload } from "@/lib/inbound/simulated";
import { uniq } from "./helpers/db";
import { ctx, ensureDomain, grantEntitlement, newUserSession, req } from "./helpers/http";

const DOMAIN = `api-${uniq()}.test`;

beforeAll(async () => {
  await ensureDomain(DOMAIN);
});

async function proUser() {
  const account = await newUserSession();
  await grantEntitlement({ userId: account.user.id }, "pro");
  return account;
}

async function newKey(token: string, name = "ci") {
  const res = await createKey(req("/api/account/keys", { method: "POST", token, json: { name } }));
  return { res, body: await res.json() };
}

async function proKey() {
  const account = await proUser();
  const { body } = await newKey(account.token);
  return { ...account, key: body.key as string, keyId: body.id as string };
}

/** Appel serveur à serveur : ni cookie ni Origin. */
function apiReq(path: string, key: string | null, opts: { method?: string; json?: unknown; ip?: string } = {}) {
  const headers: Record<string, string> = key ? { "x-api-key": key } : {};
  return req(path, { ...opts, headers, origin: null });
}

async function create(key: string | null, json: unknown = { domain: DOMAIN }, ip?: string) {
  const res = await createInbox(apiReq("/api/v1/inbox", key, { method: "POST", json, ip }));
  return { res, body: await res.json() };
}

const list = (key: string, address: string) =>
  listMessages(apiReq(`/api/v1/inbox/${address}/messages`, key), ctx({ address }));

async function receive(address: string) {
  const res = await inbound(
    req("/api/webhooks/inbound", {
      method: "POST",
      origin: null,
      json: buildSimulatedPayload(address, "code"),
      headers: { "x-webhook-secret": process.env.INBOUND_WEBHOOK_SECRET! },
    }),
  );
  expect(res.status).toBe(200);
}

describe("clés API", () => {
  it("exige un compte Pro et n'affiche la valeur qu'une fois, stockée hachée", async () => {
    const free = await newUserSession();
    expect((await newKey(free.token)).res.status).toBe(403);
    expect((await createKey(req("/api/account/keys", { method: "POST", json: { name: "x" } }))).status).toBe(401);

    const account = await proUser();
    const { res, body } = await newKey(account.token);
    expect(res.status).toBe(201);
    expect(body.key).toMatch(/^vmk_[A-Za-z0-9_-]{43}$/);
    const rows = await getDb().select().from(s.apiKeys).where(eq(s.apiKeys.userId, account.user.id));
    expect(JSON.stringify(rows)).not.toContain(body.key);
    const listed = await (await listKeys(req("/api/account/keys", { token: account.token }))).text();
    expect(listed).toContain(body.prefix);
    expect(listed).not.toContain(body.key);
  });

  it("limite le nombre de clés actives et protège la création contre le CSRF", async () => {
    const account = await proUser();
    for (let i = 0; i < 10; i++) expect((await newKey(account.token, `k${i}`)).res.status).toBe(201);
    expect((await newKey(account.token)).res.status).toBe(409);
    const forged = await createKey(
      req("/api/account/keys", { method: "POST", token: account.token, json: { name: "x" }, origin: "https://pirate.example" }),
    );
    expect(forged.status).toBe(403);
  });

  it("seul son propriétaire peut révoquer une clé, avec effet immédiat", async () => {
    const owner = await proKey();
    const other = await proUser();
    const revoke = (token: string) =>
      revokeKey(req(`/api/account/keys/${owner.keyId}`, { method: "DELETE", token }), ctx({ id: owner.keyId }));
    expect((await revoke(other.token)).status).toBe(404);
    expect((await create(owner.key)).res.status).toBe(201);
    expect((await revoke(owner.token)).status).toBe(204);
    expect((await create(owner.key)).res.status).toBe(401);
  });
});

describe("/api/v1", () => {
  it("refuse sans clé, avec une clé inconnue, et ne pose aucun en-tête CORS ni cookie", async () => {
    const none = await create(null);
    expect(none.res.status).toBe(401);
    expect(none.body.error.code).toBe("missing_api_key");
    expect((await create(`vmk_${"a".repeat(43)}`)).res.status).toBe(401);

    const { key } = await proKey();
    const ok = await create(key);
    expect(ok.res.status).toBe(201);
    expect(ok.res.headers.get("access-control-allow-origin")).toBeNull();
    expect(ok.res.headers.get("set-cookie")).toBeNull();
    expect(ok.res.headers.get("x-ratelimit-limit")).toBe(String(PLAN_LIMITS.pro.apiRequestsPerMinute));
  });

  it("ne se contente pas d'un cookie de session", async () => {
    const account = await proUser();
    const res = await createInbox(req("/api/v1/inbox", { method: "POST", token: account.token, json: {} }));
    expect(res.status).toBe(401);
  });

  it("bloque les essais de clés en rafale depuis une même IP", async () => {
    const ip = "203.0.113.77";
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await create(`vmk_${"b".repeat(43)}`, {}, ip)).res.status);
    // La fenêtre peut tourner pendant la boucle : au moins un refus 429 dès que 31 essais tombent dans la même.
    expect(statuses.every((v) => v === 401 || v === 429)).toBe(true);
    expect(statuses).toContain(429);
  });

  it("refuse quand l'offre Pro est terminée", async () => {
    const { key, user } = await proKey();
    await getDb().update(s.entitlements).set({ status: "revoked" }).where(eq(s.entitlements.ownerUserId, user.id));
    const res = await create(key);
    expect(res.res.status).toBe(403);
    expect(res.body.error.code).toBe("plan_required");
  });

  it("refuse un compte suspendu", async () => {
    const { key, user } = await proKey();
    await getDb().update(s.users).set({ status: "suspended" }).where(eq(s.users.id, user.id));
    expect((await create(key)).res.status).toBe(403);
  });

  it("crée, lit et supprime ; une autre clé ne voit rien", async () => {
    const mine = await proKey();
    const theirs = await proKey();
    const name = `essai-${uniq()}`;
    const made = await create(mine.key, { domain: DOMAIN, localPart: name });
    expect(made.body.address).toBe(`${name}@${DOMAIN}`);
    const address = made.body.address as string;
    await receive(address);

    const listed = await (await list(mine.key, address)).json();
    expect(listed.messages).toHaveLength(1);
    expect(listed.messages[0].codes).toHaveLength(1);
    const messageId = listed.messages[0].id as string;
    const detail = await (
      await getMessage(apiReq(`/api/v1/inbox/${address}/messages/${messageId}`, mine.key), ctx({ address, messageId }))
    ).json();
    expect(detail.text).toContain(listed.messages[0].codes[0]);
    // Adresse encodée dans l'URL : même résultat.
    expect((await list(mine.key, encodeURIComponent(address))).status).toBe(200);

    expect((await list(theirs.key, address)).status).toBe(404);
    const stolen = await getMessage(
      apiReq(`/api/v1/inbox/${address}/messages/${messageId}`, theirs.key),
      ctx({ address, messageId }),
    );
    expect(stolen.status).toBe(404);
    const remove = (key: string) => deleteInbox(apiReq(`/api/v1/inbox/${address}`, key, { method: "DELETE" }), ctx({ address }));
    expect((await remove(theirs.key)).status).toBe(404);
    expect((await remove(mine.key)).status).toBe(204);
    expect((await list(mine.key, address)).status).toBe(404);
  });

  it("applique la limite par clé", async () => {
    const { key, keyId } = await proKey();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 1000));
      await getDb()
        .insert(s.rateLimits)
        .values({ bucket: `api:key:${keyId}`, windowStart: new Date(Date.now() - 1000), count: PLAN_LIMITS.pro.apiRequestsPerMinute });
      const res = await create(key);
      expect(res.res.status).toBe(429);
      expect(res.res.headers.get("retry-after")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
