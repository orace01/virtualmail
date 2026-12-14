import { describe, expect, it } from "vitest";
import { inboundPayloadSchema, normalizeAddress } from "@/lib/inbound/schema";
import { buildSimulatedPayload } from "@/lib/inbound/simulated";

describe("contrat entrant v1", () => {
  it("accepte un payload conforme", () => {
    for (const preset of ["code", "html", "phishing"] as const) {
      expect(inboundPayloadSchema.safeParse(buildSimulatedPayload("a@b.test", preset)).success, preset).toBe(true);
    }
  });

  it("refuse les champs inconnus", () => {
    const payload = { ...buildSimulatedPayload("a@b.test"), raw: "MIME brut" };
    expect(inboundPayloadSchema.safeParse(payload).success).toBe(false);
  });

  it("refuse une mauvaise version, une clé d'idempotence invalide ou trop de pièces jointes", () => {
    const base = buildSimulatedPayload("a@b.test");
    expect(inboundPayloadSchema.safeParse({ ...base, version: 2 }).success).toBe(false);
    expect(inboundPayloadSchema.safeParse({ ...base, dedupKey: "xyz" }).success).toBe(false);
    const attachments = Array.from({ length: 21 }, () => ({ filename: "a", mimeType: "text/plain", size: 1 }));
    expect(inboundPayloadSchema.safeParse({ ...base, attachments }).success).toBe(false);
  });

  it("refuse un texte ou un HTML trop volumineux (en octets UTF-8)", () => {
    const base = buildSimulatedPayload("a@b.test");
    expect(inboundPayloadSchema.safeParse({ ...base, text: "é".repeat(64_001) }).success).toBe(false);
    expect(inboundPayloadSchema.safeParse({ ...base, html: "x".repeat(512_001) }).success).toBe(false);
  });

  it("normalise l'adresse destinataire", () => {
    expect(normalizeAddress("  Abc.DEF@Boite.TEST ")).toBe("abc.def@boite.test");
    expect(normalizeAddress("pas une adresse")).toBeNull();
    expect(normalizeAddress("a@b")).toBeNull();
    expect(normalizeAddress('"a b"@c.test')).toBeNull();
  });
});
