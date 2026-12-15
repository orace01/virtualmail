import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/lib/db/schema";
import { createTestDb, uniq, violatedConstraint } from "./helpers/db";

const { db, close } = createTestDb();
const inOneHour = () => new Date(Date.now() + 3600_000);

let domainId: string;
let productCode: string;

async function newSession() {
  const [row] = await db
    .insert(s.sessions)
    .values({ tokenHash: `h-${uniq()}`, expiresAt: inOneHour() })
    .returning();
  return row;
}

async function newUser() {
  const [row] = await db.insert(s.users).values({ email: `u-${uniq()}@exemple.test` }).returning();
  return row;
}

async function newTransaction(ownerSessionId: string) {
  const [row] = await db
    .insert(s.transactions)
    .values({
      productCode,
      ownerSessionId,
      amountMinor: 100,
      currency: "EUR",
      externalReference: `VM-${uniq()}`,
      withdrawalWaiverAt: new Date(),
    })
    .returning();
  return row;
}

beforeAll(async () => {
  const [d] = await db.insert(s.domains).values({ name: `d-${uniq()}.test` }).returning();
  domainId = d.id;
  productCode = `p_${uniq()}`;
  await db.insert(s.products).values({ code: productCode, name: "Test", tier: "pass", durationSeconds: 3600 });
});

afterAll(() => close());

describe("contraintes du schéma", () => {
  it("une boîte doit avoir exactement un propriétaire", async () => {
    const session = await newSession();
    const user = await newUser();
    const local = uniq();
    const base = { localPart: local, domainId, address: `${local}@x.test`, tier: "free" as const, expiresAt: inOneHour() };

    expect(await violatedConstraint(db.insert(s.inboxes).values(base))).toBe("inboxes_one_owner");
    expect(
      await violatedConstraint(
        db.insert(s.inboxes).values({ ...base, ownerSessionId: session.id, ownerUserId: user.id }),
      ),
    ).toBe("inboxes_one_owner");
    await expect(db.insert(s.inboxes).values({ ...base, ownerSessionId: session.id })).resolves.toBeDefined();
  });

  it("les adresses sont uniques et stockées en minuscules", async () => {
    const session = await newSession();
    const local = uniq();
    const row = { localPart: local, domainId, address: `${local}@x.test`, tier: "free" as const, ownerSessionId: session.id, expiresAt: inOneHour() };
    await db.insert(s.inboxes).values(row);
    expect(await violatedConstraint(db.insert(s.inboxes).values(row))).toBe("inboxes_address_unique");
    expect(
      await violatedConstraint(db.insert(s.inboxes).values({ ...row, address: `${local.toUpperCase()}A@X.TEST` })),
    ).toBe("inboxes_address_lower");
  });

  it("une boîte ne peut pas expirer avant sa création", async () => {
    const session = await newSession();
    const local = uniq();
    expect(
      await violatedConstraint(
        db.insert(s.inboxes).values({
          localPart: local, domainId, address: `${local}@x.test`, tier: "free", ownerSessionId: session.id,
          expiresAt: new Date(Date.now() - 1000),
        }),
      ),
    ).toBe("inboxes_expiry_after_creation");
  });

  it("une adresse déjà attribuée ne peut pas être réenregistrée", async () => {
    const hash = `sha-${uniq()}`;
    await db.insert(s.usedAddresses).values({ addressHash: hash });
    expect(await violatedConstraint(db.insert(s.usedAddresses).values({ addressHash: hash }))).toBe(
      "used_addresses_pkey",
    );
  });

  it("un même message (dedup_key) n'est enregistré qu'une fois par boîte", async () => {
    const session = await newSession();
    const local = uniq();
    const [inbox] = await db
      .insert(s.inboxes)
      .values({ localPart: local, domainId, address: `${local}@x.test`, tier: "free", ownerSessionId: session.id, expiresAt: inOneHour() })
      .returning();
    const msg = { inboxId: inbox.id, dedupKey: "k1", envelopeFrom: "a@b.test", sizeBytes: 10, expiresAt: inbox.expiresAt };
    await db.insert(s.messages).values(msg);
    expect(await violatedConstraint(db.insert(s.messages).values(msg))).toBe("messages_inbox_dedup_uq");
    // ON CONFLICT DO NOTHING : rejeu silencieux, aucun doublon.
    const replay = await db.insert(s.messages).values(msg).onConflictDoNothing().returning();
    expect(replay).toHaveLength(0);
  });

  it("supprimer une session supprime ses boîtes et leurs messages", async () => {
    const session = await newSession();
    const local = uniq();
    const [inbox] = await db
      .insert(s.inboxes)
      .values({ localPart: local, domainId, address: `${local}@x.test`, tier: "free", ownerSessionId: session.id, expiresAt: inOneHour() })
      .returning();
    await db.insert(s.messages).values({ inboxId: inbox.id, dedupKey: "k", envelopeFrom: "a@b.test", sizeBytes: 1, expiresAt: inbox.expiresAt });
    const { eq } = await import("drizzle-orm");
    await db.delete(s.sessions).where(eq(s.sessions.id, session.id));
    expect(await db.select().from(s.inboxes).where(eq(s.inboxes.id, inbox.id))).toHaveLength(0);
    expect(await db.select().from(s.messages).where(eq(s.messages.inboxId, inbox.id))).toHaveLength(0);
  });

  it("une transaction ne peut produire qu'un seul droit (activation idempotente)", async () => {
    const session = await newSession();
    const tx = await newTransaction(session.id);
    const ent = {
      tier: "pass" as const, productCode, ownerSessionId: session.id, sourceTransactionId: tx.id,
      startsAt: new Date(), endsAt: inOneHour(),
    };
    await db.insert(s.entitlements).values(ent);
    expect(await violatedConstraint(db.insert(s.entitlements).values(ent))).toBe(
      "entitlements_source_transaction_id_unique",
    );
  });

  it("un droit ne peut pas être gratuit ni avoir une période inversée", async () => {
    const session = await newSession();
    const tx = await newTransaction(session.id);
    const ent = { productCode, ownerSessionId: session.id, sourceTransactionId: tx.id, startsAt: new Date(), endsAt: inOneHour() };
    expect(await violatedConstraint(db.insert(s.entitlements).values({ ...ent, tier: "free" }))).toBe(
      "entitlements_paid_tier",
    );
    expect(
      await violatedConstraint(db.insert(s.entitlements).values({ ...ent, tier: "pass", endsAt: new Date(Date.now() - 1000) })),
    ).toBe("entitlements_period");
  });

  it("les références et clés d'idempotence de paiement sont uniques", async () => {
    const session = await newSession();
    const tx = await newTransaction(session.id);
    expect(
      await violatedConstraint(
        db.insert(s.transactions).values({
          productCode, ownerSessionId: session.id, amountMinor: 100, currency: "EUR",
          externalReference: tx.externalReference, withdrawalWaiverAt: new Date(),
        }),
      ),
    ).toBe("transactions_external_reference_unique");
    expect(
      await violatedConstraint(
        db.insert(s.transactions).values({
          productCode, ownerSessionId: session.id, amountMinor: 100, currency: "EUR",
          externalReference: `VM-${uniq()}`, idempotencyKey: tx.idempotencyKey, withdrawalWaiverAt: new Date(),
        }),
      ),
    ).toBe("transactions_idempotency_key_unique");
  });

  it("un produit sans prix ne peut pas être activé", async () => {
    expect(
      await violatedConstraint(
        db.insert(s.products).values({ code: `p_${uniq()}`, name: "X", tier: "pass", durationSeconds: 60, isActive: true }),
      ),
    ).toBe("products_active_needs_price");
    expect(
      await violatedConstraint(
        db.insert(s.products).values({ code: `p_${uniq()}`, name: "X", tier: "pass", durationSeconds: 60, priceMinor: 0 }),
      ),
    ).toBe("products_price_positive");
  });

  it("une livraison de webhook n'est enregistrée qu'une fois", async () => {
    const row = { provider: "mepaye", deliveryId: `dlv-${uniq()}`, eventType: "payment.succeeded" };
    await db.insert(s.webhookEvents).values(row);
    expect(await violatedConstraint(db.insert(s.webhookEvents).values(row))).toBe("webhook_events_delivery_uq");
  });

  it("le hash d'une clé API est unique", async () => {
    const user = await newUser();
    const key = { userId: user.id, name: "k", prefix: "vm_", keyHash: `kh-${uniq()}` };
    await db.insert(s.apiKeys).values(key);
    expect(await violatedConstraint(db.insert(s.apiKeys).values(key))).toBe("api_keys_key_hash_unique");
  });
});
