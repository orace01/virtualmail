import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as listState, POST as createInboxRoute } from "@/app/api/inbox/route";
import { DELETE as deleteInboxRoute } from "@/app/api/inbox/[id]/route";
import { GET as listMessagesRoute } from "@/app/api/inbox/[id]/messages/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { uniq } from "./helpers/db";
import { ctx, ensureDomain, grantEntitlement, newAnonSession, newUserSession, randomIp, req, tokenFromSetCookie } from "./helpers/http";

const PUBLIC_DOMAIN = `pub-${uniq()}.test`;
const PRIVATE_DOMAIN = `priv-${uniq()}.test`;

beforeAll(async () => {
  await ensureDomain(PUBLIC_DOMAIN);
  await ensureDomain(PRIVATE_DOMAIN, { isPrivate: true });
});

async function create(token: string | null, json: unknown = {}, ip = randomIp()) {
  const res = await createInboxRoute(req("/api/inbox", { method: "POST", token, json, ip }));
  const body = await res.json();
  return { res, body };
}

describe("création de boîte (web)", () => {
  it("crée une session anonyme et une boîte en un appel, avec un cookie sûr", async () => {
    const { res, body } = await create(null);
    expect(res.status).toBe(201);
    expect(body.inbox.address).toMatch(/^[a-z0-9]{10}@[a-z0-9.-]+$/);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/vm_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const token = tokenFromSetCookie(res);
    const state = await (await listState(req("/api/inbox", { token }))).json();
    expect(state.inboxes.map((i: { id: string }) => i.id)).toEqual([body.inbox.id]);
    expect(state.plan.tier).toBe("free");
  });

  it("l'état sans session ne crée aucune session", async () => {
    const res = await listState(req("/api/inbox"));
    expect(res.headers.get("set-cookie")).toBeNull();
    expect((await res.json()).inboxes).toEqual([]);
  });

  it("refuse les requêtes sans Origin ou venant d'un autre site (CSRF)", async () => {
    const noOrigin = await createInboxRoute(req("/api/inbox", { method: "POST", json: {}, origin: null }));
    expect(noOrigin.status).toBe(403);
    const evil = await createInboxRoute(req("/api/inbox", { method: "POST", json: {}, origin: "https://pirate.example" }));
    expect(evil.status).toBe(403);
    const crossSite = await createInboxRoute(
      req("/api/inbox", { method: "POST", json: {}, headers: { "sec-fetch-site": "cross-site" } }),
    );
    expect(crossSite.status).toBe(403);
  });

  it("refuse les champs inconnus", async () => {
    const { session, token } = await newAnonSession();
    void session;
    const { res } = await create(token, { domain: PUBLIC_DOMAIN, admin: true });
    expect(res.status).toBe(422);
  });

  it("gratuit : pas de domaine réservé ni de nom personnalisé", async () => {
    const { token } = await newAnonSession();
    expect((await create(token, { domain: PRIVATE_DOMAIN })).body.error.code).toBe("domain_not_allowed");
    expect((await create(token, { localPart: "mon-alias" })).body.error.code).toBe("custom_not_allowed");
    expect((await create(token, { domain: "inconnu.test" })).body.error.code).toBe("domain_not_found");
  });

  it("gratuit : au plus 3 adresses actives", async () => {
    const { token } = await newAnonSession();
    for (let i = 0; i < 3; i++) expect((await create(token, { domain: PUBLIC_DOMAIN })).res.status).toBe(201);
    const { res, body } = await create(token, { domain: PUBLIC_DOMAIN });
    expect(res.status).toBe(429);
    expect(body.error.code).toBe("too_many_active");
  });

  it("limite les créations par IP, toutes sessions confondues", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const { token } = await newAnonSession();
      statuses.push((await create(token, { domain: PUBLIC_DOMAIN }, ip)).res.status);
    }
    expect(statuses.slice(0, 10).every((st) => st === 201)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("pass actif : domaine réservé et nom personnalisé autorisés, noms réservés refusés", async () => {
    const { session, token } = await newAnonSession();
    await grantEntitlement({ sessionId: session.id }, "pass");
    const local = `alias-${uniq()}`;
    const { res, body } = await create(token, { domain: PRIVATE_DOMAIN, localPart: local.toUpperCase() });
    expect(res.status).toBe(201);
    expect(body.inbox.address).toBe(`${local}@${PRIVATE_DOMAIN}`);
    expect((await create(token, { localPart: "postmaster" })).body.error.code).toBe("reserved_local_part");
  });

  it("une adresse déjà attribuée n'est jamais redonnée à quelqu'un d'autre", async () => {
    const local = `unique-${uniq()}`;
    const first = await newUserSession();
    await grantEntitlement({ userId: first.user.id }, "pass");
    const a = await create(first.token, { domain: PUBLIC_DOMAIN, localPart: local });
    expect(a.res.status).toBe(201);

    // Même après suppression de la boîte, un autre compte ne peut pas la reprendre…
    await getDb().delete(s.inboxes).where(eq(s.inboxes.id, a.body.inbox.id));
    const other = await newUserSession();
    await grantEntitlement({ userId: other.user.id }, "pass");
    expect((await create(other.token, { domain: PUBLIC_DOMAIN, localPart: local })).body.error.code).toBe(
      "address_unavailable",
    );
    // …mais son titulaire d'origine peut la recréer.
    expect((await create(first.token, { domain: PUBLIC_DOMAIN, localPart: local })).res.status).toBe(201);
  });
});

describe("accès aux boîtes", () => {
  it("une autre session ne peut ni lire ni supprimer la boîte (404 identique)", async () => {
    const owner = await newAnonSession();
    const { body } = await create(owner.token, { domain: PUBLIC_DOMAIN });
    const intruder = await newAnonSession();

    const read = await listMessagesRoute(req(`/api/inbox/${body.inbox.id}/messages`, { token: intruder.token }), ctx({ id: body.inbox.id }));
    expect(read.status).toBe(404);
    const del = await deleteInboxRoute(req(`/api/inbox/${body.inbox.id}`, { method: "DELETE", token: intruder.token }), ctx({ id: body.inbox.id }));
    expect(del.status).toBe(404);
    const anonymous = await listMessagesRoute(req(`/api/inbox/${body.inbox.id}/messages`), ctx({ id: body.inbox.id }));
    expect(anonymous.status).toBe(401);
  });

  it("refuse l'accès dès l'expiration, même avant le nettoyage", async () => {
    const owner = await newAnonSession();
    const { body } = await create(owner.token, { domain: PUBLIC_DOMAIN });
    const past = new Date(Date.now() - 60_000);
    await getDb()
      .update(s.inboxes)
      .set({ createdAt: new Date(past.getTime() - 60_000), expiresAt: past })
      .where(eq(s.inboxes.id, body.inbox.id));
    const res = await listMessagesRoute(req(`/api/inbox/${body.inbox.id}/messages`, { token: owner.token }), ctx({ id: body.inbox.id }));
    expect(res.status).toBe(404);
  });

  it("refuse l'accès à une boîte suspendue et à un compte suspendu", async () => {
    const owner = await newUserSession();
    const { body } = await create(owner.token, { domain: PUBLIC_DOMAIN });
    await getDb().update(s.inboxes).set({ status: "suspended" }).where(eq(s.inboxes.id, body.inbox.id));
    expect(
      (await listMessagesRoute(req(`/api/inbox/${body.inbox.id}/messages`, { token: owner.token }), ctx({ id: body.inbox.id }))).status,
    ).toBe(404);
    await getDb().update(s.users).set({ status: "suspended" }).where(eq(s.users.id, owner.user.id));
    expect((await create(owner.token, { domain: PUBLIC_DOMAIN })).res.status).toBe(403);
  });

  it("le propriétaire peut supprimer sa boîte immédiatement", async () => {
    const owner = await newAnonSession();
    const { body } = await create(owner.token, { domain: PUBLIC_DOMAIN });
    const del = await deleteInboxRoute(req(`/api/inbox/${body.inbox.id}`, { method: "DELETE", token: owner.token }), ctx({ id: body.inbox.id }));
    expect(del.status).toBe(204);
    const after = await listMessagesRoute(req(`/api/inbox/${body.inbox.id}/messages`, { token: owner.token }), ctx({ id: body.inbox.id }));
    expect(after.status).toBe(404);
  });

  it("un identifiant mal formé donne 404 sans erreur serveur", async () => {
    const owner = await newAnonSession();
    const res = await listMessagesRoute(req("/api/inbox/pas-un-uuid/messages", { token: owner.token }), ctx({ id: "pas-un-uuid" }));
    expect(res.status).toBe(404);
  });

  it("une session révoquée ou expirée n'a plus accès", async () => {
    const owner = await newAnonSession();
    await getDb().update(s.sessions).set({ revokedAt: new Date() }).where(eq(s.sessions.id, owner.session.id));
    const state = await (await listState(req("/api/inbox", { token: owner.token }))).json();
    expect(state.inboxes).toEqual([]);
  });
});
