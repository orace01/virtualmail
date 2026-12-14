import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DELETE as deleteAccountRoute, GET as getAccountRoute } from "@/app/api/account/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { POST as verifyRoute } from "@/app/api/auth/verify/route";
import { POST as createInboxRoute } from "@/app/api/inbox/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { testOutbox } from "@/lib/resend";
import { sha256Hex } from "@/lib/security/crypto";
import { uniq } from "./helpers/db";
import { ensureDomain, newUserSession, randomIp, req, tokenFromSetCookie } from "./helpers/http";

const DOMAIN = `acc-${uniq()}.test`;

beforeAll(async () => {
  await ensureDomain(DOMAIN);
});

const newEmail = () => `compte-${uniq()}@exemple.test`;

async function askLink(email: string, opts: { token?: string | null; ip?: string } = {}) {
  const before = testOutbox.length;
  const res = await loginRoute(req("/api/auth/login", { method: "POST", json: { email }, token: opts.token, ip: opts.ip }));
  return { res, sent: testOutbox.slice(before) };
}

/** Jeton contenu dans le dernier e-mail envoyé à cette adresse. */
function tokenFor(email: string): string {
  const mail = testOutbox.filter((m) => m.to === email).at(-1);
  const match = mail?.text.match(/\/connexion\/verifier#token=([A-Za-z0-9_-]{43})/);
  if (!match) throw new Error("Aucun lien trouvé");
  return match[1];
}

async function verify(token: string, opts: { session?: string | null; confirm?: boolean } = {}) {
  return verifyRoute(req("/api/auth/verify", { method: "POST", json: { token, confirm: opts.confirm ?? true }, token: opts.session }));
}

async function anonInbox() {
  const res = await createInboxRoute(req("/api/inbox", { method: "POST", json: {}, ip: randomIp() }));
  const { inbox } = await res.json();
  return { inbox: inbox as { id: string; address: string }, session: tokenFromSetCookie(res)! };
}

describe("demande de lien de connexion", () => {
  it("répond de la même façon que le compte existe ou non, et envoie un lien sans secret en base", async () => {
    const existing = await newUserSession(newEmail());
    const fresh = newEmail();
    const a = await askLink(existing.user.email);
    const b = await askLink(fresh);
    expect(a.res.status).toBe(200);
    expect(await a.res.json()).toEqual(await b.res.json());
    expect(b.sent).toHaveLength(1);

    const token = tokenFor(fresh);
    const rows = await getDb().select().from(s.loginTokens).where(eq(s.loginTokens.email, fresh));
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(sha256Hex(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    // Aucun compte tant que le lien n'est pas confirmé.
    expect(await getDb().select().from(s.users).where(eq(s.users.email, fresh))).toHaveLength(0);
  });

  it("refuse une adresse invalide, une adresse temporaire du service et une origine étrangère", async () => {
    expect((await askLink("pas-un-email")).res.status).toBe(422);
    const own = await askLink(`x@${DOMAIN}`);
    expect(own.res.status).toBe(422);
    expect(own.sent).toHaveLength(0);
    const evil = await loginRoute(
      req("/api/auth/login", { method: "POST", json: { email: newEmail() }, origin: "https://pirate.example" }),
    );
    expect(evil.status).toBe(403);
  });

  it("limite les demandes par IP et par adresse sans révéler la limite par adresse", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await askLink(newEmail(), { ip })).res.status);
    expect(statuses.slice(0, 10).every((v) => v === 200)).toBe(true);
    expect(statuses[10]).toBe(429);

    const victim = newEmail();
    let sent = 0;
    for (let i = 0; i < 8; i++) {
      const r = await askLink(victim);
      expect(r.res.status).toBe(200);
      sent += r.sent.length;
    }
    expect(sent).toBe(5);
  });
});

describe("confirmation du lien", () => {
  it("l'aperçu ne consomme pas le jeton ; la confirmation connecte une seule fois", async () => {
    const email = newEmail();
    await askLink(email);
    const token = tokenFor(email);

    const preview = await verify(token, { confirm: false });
    expect(await preview.json()).toMatchObject({ email, purpose: "login", sameBrowser: false });
    expect(preview.headers.get("set-cookie")).toBeNull();

    const ok = await verify(token);
    expect(ok.status).toBe(200);
    expect(tokenFromSetCookie(ok)).toBeTruthy();

    const replay = await verify(token);
    expect(replay.status).toBe(400);
    expect(replay.headers.get("set-cookie")).toBeNull();
  });

  it("refuse un jeton expiré ou inventé", async () => {
    const email = newEmail();
    await askLink(email);
    const token = tokenFor(email);
    await getDb()
      .update(s.loginTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(s.loginTokens.tokenHash, sha256Hex(token)));
    expect((await verify(token)).status).toBe(400);
    expect((await verify("a".repeat(43))).status).toBe(400);
  });

  it("rattache les boîtes du navigateur qui a demandé le lien et renouvelle la session", async () => {
    const { inbox, session } = await anonInbox();
    const email = newEmail();
    await askLink(email, { token: session });
    const res = await verify(tokenFor(email), { session });
    expect(res.status).toBe(200);
    const newToken = tokenFromSetCookie(res)!;
    expect(newToken).not.toBe(session);

    const [row] = await getDb().select().from(s.inboxes).where(eq(s.inboxes.id, inbox.id));
    const [user] = await getDb().select().from(s.users).where(eq(s.users.email, email));
    expect(row.ownerUserId).toBe(user.id);
    expect(row.ownerSessionId).toBeNull();
    // L'ancienne session ne donne plus accès à rien.
    expect((await getAccountRoute(req("/api/account", { token: session }))).status).toBe(401);
    expect((await getAccountRoute(req("/api/account", { token: newToken }))).status).toBe(200);
  });

  it("ne transfère rien quand le lien est ouvert dans un autre navigateur (anti-détournement)", async () => {
    const attacker = await anonInbox();
    const victim = await anonInbox();
    const email = newEmail();
    await askLink(email, { token: attacker.session });
    expect((await verify(tokenFor(email), { session: victim.session })).status).toBe(200);

    for (const inbox of [attacker.inbox, victim.inbox]) {
      const [row] = await getDb().select().from(s.inboxes).where(eq(s.inboxes.id, inbox.id));
      expect(row.ownerUserId).toBeNull();
    }
  });

  it("refuse un compte suspendu", async () => {
    const { user } = await newUserSession(newEmail());
    await getDb().update(s.users).set({ status: "suspended" }).where(eq(s.users.id, user.id));
    await askLink(user.email);
    const res = await verify(tokenFor(user.email));
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("compte", () => {
  it("exige une connexion", async () => {
    expect((await getAccountRoute(req("/api/account"))).status).toBe(401);
    const { session } = await anonInbox();
    expect((await getAccountRoute(req("/api/account", { token: session }))).status).toBe(401);
  });

  it("la déconnexion révoque la session côté serveur", async () => {
    const { token } = await newUserSession(newEmail());
    const res = await logoutRoute(req("/api/auth/logout", { method: "POST", token }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect((await getAccountRoute(req("/api/account", { token }))).status).toBe(401);
  });

  it("la suppression exige la confirmation puis efface le compte et ses données", async () => {
    const { user, token } = await newUserSession(newEmail());
    await createInboxRoute(req("/api/inbox", { method: "POST", json: {}, token }));
    await askLink(user.email);

    const refused = await deleteAccountRoute(req("/api/account", { method: "DELETE", token, json: { confirm: "oui" } }));
    expect(refused.status).toBe(422);

    const res = await deleteAccountRoute(req("/api/account", { method: "DELETE", token, json: { confirm: "SUPPRIMER" } }));
    expect(res.status).toBe(200);
    const db = getDb();
    expect(await db.select().from(s.users).where(eq(s.users.id, user.id))).toHaveLength(0);
    expect(await db.select().from(s.inboxes).where(eq(s.inboxes.ownerUserId, user.id))).toHaveLength(0);
    expect(await db.select().from(s.loginTokens).where(eq(s.loginTokens.email, user.email))).toHaveLength(0);
    expect((await getAccountRoute(req("/api/account", { token }))).status).toBe(401);
  });
});
