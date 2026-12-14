import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/cleanup/route";
import { POST as createInboxRoute } from "@/app/api/inbox/route";
import { GET as listMessagesRoute } from "@/app/api/inbox/[id]/messages/route";
import { GET as messageRoute } from "@/app/api/inbox/[id]/messages/[messageId]/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { ingestInboundMessage } from "@/lib/domain/messages";
import { buildSimulatedPayload } from "@/lib/inbound/simulated";
import { testEnv } from "../setup/test-env.mjs";
import { uniq } from "./helpers/db";
import { BASE, ctx, ensureDomain, newAnonSession, req } from "./helpers/http";

const DOMAIN = `msg-${uniq()}.test`;

async function inboxWithMessage(preset: "code" | "html" | "phishing" = "code") {
  const owner = await newAnonSession();
  const res = await createInboxRoute(req("/api/inbox", { method: "POST", token: owner.token, json: { domain: DOMAIN } }));
  const { inbox } = await res.json();
  const result = await ingestInboundMessage(getDb(), buildSimulatedPayload(inbox.address, preset));
  return { owner, inbox, messageId: result.messageId! };
}

beforeAll(async () => {
  await ensureDomain(DOMAIN);
});

describe("lecture des messages", () => {
  it("liste les messages avec le code détecté, puis répond 304 si rien n'a changé", async () => {
    const { owner, inbox } = await inboxWithMessage("code");
    const res = await listMessagesRoute(req(`/api/inbox/${inbox.id}/messages`, { token: owner.token }), ctx({ id: inbox.id }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].codes[0]).toMatch(/^\d{6}$/);
    expect(body.messages[0].read).toBe(false);

    const etag = res.headers.get("etag")!;
    const again = await listMessagesRoute(
      req(`/api/inbox/${inbox.id}/messages`, { token: owner.token, headers: { "if-none-match": etag } }),
      ctx({ id: inbox.id }),
    );
    expect(again.status).toBe(304);
  });

  it("le détail contient texte, codes et liens, et marque le message comme lu", async () => {
    const { owner, inbox, messageId } = await inboxWithMessage("code");
    const res = await messageRoute(
      req(`/api/inbox/${inbox.id}/messages/${messageId}`, { token: owner.token }),
      ctx({ id: inbox.id, messageId }),
    );
    const { message } = await res.json();
    expect(message.codes).toHaveLength(1);
    expect(message.links[0].host).toBe("app.example");
    expect(message.senderWarning).toBeNull();
    const [row] = await getDb().select().from(s.messages).where(eq(s.messages.id, messageId));
    expect(row.readAt).not.toBeNull();
  });

  it("signale un expéditeur non authentifié et un lien trompeur", async () => {
    const { owner, inbox, messageId } = await inboxWithMessage("phishing");
    const { message } = await (
      await messageRoute(req(`/api/inbox/${inbox.id}/messages/${messageId}`, { token: owner.token }), ctx({ id: inbox.id, messageId }))
    ).json();
    expect(message.senderWarning).toBe("failed");
    expect(message.links[0]).toMatchObject({ host: "pirate.example", deceptiveText: "banque.example" });
  });

  it("un message n'est lisible que depuis sa propre boîte et par son propriétaire", async () => {
    const a = await inboxWithMessage();
    const b = await inboxWithMessage();
    // Message de A demandé via la boîte de B (dont B est propriétaire) : introuvable.
    const cross = await messageRoute(
      req(`/api/inbox/${b.inbox.id}/messages/${a.messageId}`, { token: b.owner.token }),
      ctx({ id: b.inbox.id, messageId: a.messageId }),
    );
    expect(cross.status).toBe(404);
    // Boîte de A demandée par B : introuvable.
    const foreign = await messageRoute(
      req(`/api/inbox/${a.inbox.id}/messages/${a.messageId}`, { token: b.owner.token }),
      ctx({ id: a.inbox.id, messageId: a.messageId }),
    );
    expect(foreign.status).toBe(404);
  });
});

describe("nettoyage planifié", () => {
  const cron = (auth: string | null, method: "GET" | "POST" = "POST") =>
    (method === "GET" ? cronGet : cronPost)(
      new Request(`${BASE}/api/cron/cleanup`, { method, headers: auth ? { authorization: auth } : {} }),
    );

  it("exige le secret de cron", async () => {
    expect((await cron(null)).status).toBe(401);
    expect((await cron("Bearer mauvais")).status).toBe(401);
    expect((await cron(testEnv.CRON_SECRET)).status).toBe(401);
  });

  it("supprime boîtes et messages expirés et conserve les autres", async () => {
    const expired = await inboxWithMessage();
    const active = await inboxWithMessage();
    const past = new Date(Date.now() - 1000);
    await getDb().update(s.messages).set({ expiresAt: past }).where(eq(s.messages.inboxId, expired.inbox.id));
    await getDb()
      .update(s.inboxes)
      .set({ createdAt: new Date(past.getTime() - 1000), expiresAt: past })
      .where(eq(s.inboxes.id, expired.inbox.id));

    const res = await cron(`Bearer ${testEnv.CRON_SECRET}`, "GET");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deleted.inboxes).toBeGreaterThanOrEqual(1);

    expect(await getDb().select().from(s.inboxes).where(eq(s.inboxes.id, expired.inbox.id))).toHaveLength(0);
    expect(await getDb().select().from(s.messages).where(eq(s.messages.id, expired.messageId))).toHaveLength(0);
    expect(await getDb().select().from(s.messages).where(eq(s.messages.id, active.messageId))).toHaveLength(1);
  });
});
