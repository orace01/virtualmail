import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as getAccount } from "@/app/api/account/route";
import { POST as createInbox } from "@/app/api/inbox/route";
import { POST as inbound } from "@/app/api/webhooks/inbound/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { addDomain, setDomainActive, setInboxSuspended, setUserSuspended } from "@/lib/domain/admin";
import { buildSimulatedPayload } from "@/lib/inbound/simulated";
import { uniq } from "./helpers/db";
import { newUserSession, req } from "./helpers/http";

const deliver = (address: string) =>
  inbound(
    req("/api/webhooks/inbound", {
      method: "POST",
      origin: null,
      json: buildSimulatedPayload(address, "code"),
      headers: { "x-webhook-secret": process.env.INBOUND_WEBHOOK_SECRET! },
    }),
  );

async function inboxOn(domain: string, token?: string) {
  const res = await createInbox(req("/api/inbox", { method: "POST", token, json: { domain } }));
  return (await res.json()).inbox.address as string;
}

describe("actions d'exploitation", () => {
  it("suspend une boîte puis un domaine : plus aucune réception", async () => {
    const domain = `adm-${uniq()}.test`;
    await addDomain(getDb(), domain.toUpperCase(), false);
    const address = await inboxOn(domain);
    expect((await deliver(address)).status).toBe(200);

    expect(await setInboxSuspended(getDb(), address, true)).toBe(true);
    expect((await deliver(address)).status).toBe(404);
    await setInboxSuspended(getDb(), address, false);
    expect((await deliver(address)).status).toBe(200);

    await setDomainActive(getDb(), domain, false);
    expect((await deliver(address)).status).toBe(404);
  });

  it("suspendre un compte coupe ses sessions et sa réception, et laisse une trace", async () => {
    const domain = `adm-${uniq()}.test`;
    await addDomain(getDb(), domain, false);
    const { user, token } = await newUserSession();
    const address = await inboxOn(domain, token);
    expect(await setUserSuspended(getDb(), user.email, true)).toBe(true);
    expect((await getAccount(req("/api/account", { token }))).status).toBe(401);
    expect((await deliver(address)).status).toBe(404);
    const trail = await getDb().select().from(s.auditLog).where(eq(s.auditLog.targetId, user.id));
    expect(trail.map((t) => t.action)).toContain("user.suspend");
  });

  it("refuse un nom de domaine invalide", async () => {
    await expect(addDomain(getDb(), "pas un domaine", false)).rejects.toThrow();
  });
});
