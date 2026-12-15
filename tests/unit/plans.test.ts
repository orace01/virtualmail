import { describe, expect, it } from "vitest";
import { PLAN_LIMITS, PLAN_TIERS, PRODUCT_DEFINITIONS } from "@/lib/config/plans";

describe("configuration des offres", () => {
  it("la boîte gratuite dure 30 minutes (cahier des charges)", () => {
    expect(PLAN_LIMITS.free.inboxTtlSeconds).toBe(30 * 60);
  });

  it("le gratuit n'a accès ni aux domaines privés, ni aux alias, ni à l'API", () => {
    expect(PLAN_LIMITS.free.privateDomains).toBe(false);
    expect(PLAN_LIMITS.free.customLocalPart).toBe(false);
    expect(PLAN_LIMITS.free.apiAccess).toBe(false);
  });

  it("seul Pro donne accès à l'API", () => {
    for (const tier of PLAN_TIERS) {
      expect(PLAN_LIMITS[tier].apiAccess, tier).toBe(tier === "pro");
      expect(PLAN_LIMITS[tier].apiRequestsPerMinute > 0, tier).toBe(tier === "pro");
    }
  });

  it("toutes les limites sont des entiers positifs", () => {
    for (const tier of PLAN_TIERS) {
      const l = PLAN_LIMITS[tier];
      for (const n of [l.inboxTtlSeconds, l.maxActiveInboxes, l.inboxCreatesPerHour, l.maxMessagesPerInbox]) {
        expect(Number.isInteger(n) && n > 0, tier).toBe(true);
      }
    }
  });

  it("les produits ont des codes uniques et ne contiennent aucun prix", () => {
    const codes = PRODUCT_DEFINITIONS.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const p of PRODUCT_DEFINITIONS) expect(p).not.toHaveProperty("priceMinor");
  });
});
