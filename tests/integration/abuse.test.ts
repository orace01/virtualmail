import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as report } from "@/app/api/abuse/route";
import { POST as createInbox } from "@/app/api/inbox/route";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { uniq } from "./helpers/db";
import { ensureDomain, randomIp, req } from "./helpers/http";

const DOMAIN = `abuse-${uniq()}.test`;

beforeAll(async () => {
  await ensureDomain(DOMAIN);
});

const send = (json: unknown, opts: { ip?: string; origin?: string } = {}) =>
  report(req("/api/abuse", { method: "POST", json, ...opts }));

describe("signalement d'abus", () => {
  it("répond de la même façon que l'adresse existe ou non et relie la boîte connue", async () => {
    const made = await (await createInbox(req("/api/inbox", { method: "POST", json: {} }))).json();
    const known = await send({ address: made.inbox.address.toUpperCase(), category: "phishing", details: "exemple", email: "" });
    const unknownAddress = `rien-${uniq()}@${DOMAIN}`;
    const unknown = await send({ address: unknownAddress, category: "spam" });
    expect(known.status).toBe(201);
    expect(await known.json()).toEqual(await unknown.json());

    const [linked] = await getDb().select().from(s.abuseReports).where(eq(s.abuseReports.address, made.inbox.address));
    expect(linked.inboxId).toBe(made.inbox.id);
    expect(linked.status).toBe("open");
    const [unlinked] = await getDb().select().from(s.abuseReports).where(eq(s.abuseReports.address, unknownAddress));
    expect(unlinked.inboxId).toBeNull();
  });

  it("valide les champs, refuse une autre origine et limite par IP", async () => {
    expect((await send({ address: "a@b.test", category: "autre-chose" })).status).toBe(422);
    expect((await send({ address: "a@b.test", category: "spam", details: "x".repeat(2001) })).status).toBe(422);
    expect((await send({ address: "a@b.test", category: "spam" }, { origin: "https://pirate.example" })).status).toBe(403);
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await send({ address: "a@b.test", category: "spam" }, { ip })).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});
