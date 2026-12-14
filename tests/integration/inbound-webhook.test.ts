import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as createInboxRoute } from "@/app/api/inbox/route";
import { POST as inbound } from "@/app/api/webhooks/inbound/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { buildSimulatedPayload } from "@/lib/inbound/simulated";
import { testEnv } from "../setup/test-env.mjs";
import { uniq } from "./helpers/db";
import { BASE, ensureDomain, newAnonSession, req } from "./helpers/http";

const SECRET = testEnv.INBOUND_WEBHOOK_SECRET;
const DOMAIN = `in-${uniq()}.test`;

function post(body: unknown, headers: Record<string, string> = {}) {
  return inbound(
    new Request(`${BASE}/api/webhooks/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-webhook-secret": SECRET, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

async function newInbox() {
  const { token } = await newAnonSession();
  const res = await createInboxRoute(req("/api/inbox", { method: "POST", token, json: { domain: DOMAIN } }));
  const { inbox } = await res.json();
  return inbox as { id: string; address: string };
}

const messagesOf = (inboxId: string) => getDb().select().from(s.messages).where(eq(s.messages.inboxId, inboxId));

beforeAll(async () => {
  await ensureDomain(DOMAIN);
});

describe("webhook entrant : authentification et validation", () => {
  it("refuse sans secret ou avec un mauvais secret, sans divulguer le secret", async () => {
    const payload = buildSimulatedPayload(`x@${DOMAIN}`);
    for (const headers of [{ "x-webhook-secret": "" }, { "x-webhook-secret": "mauvais" }, { "x-webhook-secret": SECRET + "x" }]) {
      const res = await post(payload, headers);
      expect(res.status).toBe(401);
      expect(await res.text()).not.toContain(SECRET);
    }
  });

  it("refuse un mauvais type de contenu", async () => {
    const res = await post(buildSimulatedPayload(`x@${DOMAIN}`), { "content-type": "text/plain" });
    expect(res.status).toBe(415);
  });

  it("refuse un corps trop volumineux (déclaré ou réel)", async () => {
    expect((await post("{}", { "content-length": String(3 * 1024 * 1024) })).status).toBe(413);
    const huge = JSON.stringify({ pad: "x".repeat(2 * 1024 * 1024 + 10) });
    expect((await post(huge)).status).toBe(413);
  });

  it("refuse un JSON invalide ou non conforme au contrat", async () => {
    expect((await post("{pas du json")).status).toBe(400);
    expect((await post({ version: 1 })).status).toBe(422);
    expect((await post({ ...buildSimulatedPayload(`x@${DOMAIN}`), extra: true })).status).toBe(422);
  });
});

describe("webhook entrant : réception", () => {
  it("rejette un destinataire inconnu (404 → rejet SMTP par le Worker)", async () => {
    const res = await post(buildSimulatedPayload(`inconnu-${uniq()}@${DOMAIN}`));
    expect(res.status).toBe(404);
  });

  it("enregistre le message, une seule fois (idempotence)", async () => {
    const inbox = await newInbox();
    const payload = buildSimulatedPayload(inbox.address);
    const first = await post(payload);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ status: "stored" });
    const second = await post(payload);
    expect(await second.json()).toEqual({ status: "duplicate" });
    expect(await messagesOf(inbox.id)).toHaveLength(1);
  });

  it("compare l'adresse sans tenir compte de la casse", async () => {
    const inbox = await newInbox();
    const res = await post(buildSimulatedPayload(inbox.address.toUpperCase()));
    expect(res.status).toBe(200);
    expect(await messagesOf(inbox.id)).toHaveLength(1);
  });

  it("nettoie le HTML avant stockage et extrait les liens d'origine", async () => {
    const inbox = await newInbox();
    await post(buildSimulatedPayload(inbox.address, "html"));
    const [msg] = await messagesOf(inbox.id);
    expect(msg.htmlSanitized).not.toMatch(/<script|alert\(|tracker\.example|\shref=/i);
    expect(msg.textBody).toContain("Bienvenue");
    expect(msg.links.map((l) => l.url)).toContain("https://app.example/confirm?token=abc123");
  });

  it("refuse les messages pour une boîte expirée, suspendue ou sur un domaine inactif", async () => {
    const expired = await newInbox();
    const past = new Date(Date.now() - 1000);
    await getDb().update(s.inboxes).set({ createdAt: new Date(past.getTime() - 1000), expiresAt: past }).where(eq(s.inboxes.id, expired.id));
    expect((await post(buildSimulatedPayload(expired.address))).status).toBe(404);

    const suspended = await newInbox();
    await getDb().update(s.inboxes).set({ status: "suspended" }).where(eq(s.inboxes.id, suspended.id));
    expect((await post(buildSimulatedPayload(suspended.address))).status).toBe(404);

    const otherDomain = `off-${uniq()}.test`;
    await ensureDomain(otherDomain);
    const { token } = await newAnonSession();
    const { inbox } = await (await createInboxRoute(req("/api/inbox", { method: "POST", token, json: { domain: otherDomain } }))).json();
    await ensureDomain(otherDomain, { isActive: false });
    expect((await post(buildSimulatedPayload(inbox.address))).status).toBe(404);
  });

  it("refuse les nouveaux messages quand la boîte est pleine (429)", async () => {
    const inbox = await newInbox();
    const [row] = await getDb().select().from(s.inboxes).where(eq(s.inboxes.id, inbox.id));
    await getDb()
      .insert(s.messages)
      .values(
        Array.from({ length: 30 }, () => ({
          inboxId: inbox.id,
          dedupKey: createHash("sha256").update(randomBytes(8)).digest("hex"),
          envelopeFrom: "a@b.test",
          sizeBytes: 1,
          expiresAt: row.expiresAt,
        })),
      );
    const res = await post(buildSimulatedPayload(inbox.address));
    expect(res.status).toBe(429);
  });
});
