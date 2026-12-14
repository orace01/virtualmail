import { describe, expect, it } from "vitest";
import { randomReadable, randomToken, safeEqual, sha256Hex } from "@/lib/security/crypto";
import { isSensitiveKey } from "@/lib/log";
import { parseCookies } from "@/lib/security/request";
import { computeInboxExpiry, FREE_PLAN } from "@/lib/domain/plan";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { validateLocalPart } from "@/lib/domain/inboxes";

describe("cryptographie", () => {
  it("compare en temps constant, quelle que soit la longueur", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });

  it("génère des jetons de 256 bits uniques", () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });

  it("génère des chaînes lisibles sans caractères ambigus", () => {
    const s = randomReadable(1000);
    expect(s).toHaveLength(1000);
    expect(s).toMatch(/^[a-km-np-z2-9]+$/);
  });

  it("calcule un SHA-256 hexadécimal", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("journal expurgé", () => {
  it("masque les champs sensibles", () => {
    for (const key of ["token", "apiKey", "secret", "email", "address", "text", "html", "ip", "clientIp", "otp", "signature"]) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
    for (const key of ["outcome", "inboxId", "size", "statusCode", "ownership", "event"]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });
});

describe("cookies", () => {
  it("lit les cookies et ignore les valeurs mal formées", () => {
    const c = parseCookies("a=1; vm_session=abc%20d; bad; b=%E0%A4%A");
    expect(c.get("a")).toBe("1");
    expect(c.get("vm_session")).toBe("abc d");
    expect(c.has("b")).toBe(false);
  });
});

describe("expiration des boîtes", () => {
  const now = new Date("2026-12-15T10:00:00Z");

  it("gratuit : 30 minutes", () => {
    expect(computeInboxExpiry(FREE_PLAN, now).toISOString()).toBe("2026-12-15T10:30:00.000Z");
  });

  it("payant : plafonnée par la fin du droit, jamais sous la durée du gratuit", () => {
    const pass = { tier: "pass" as const, limits: PLAN_LIMITS.pass, endsAt: new Date("2026-12-16T10:00:00Z") };
    expect(computeInboxExpiry(pass, now).toISOString()).toBe("2026-12-16T10:00:00.000Z");
    const ending = { ...pass, endsAt: new Date("2026-12-15T10:05:00Z") };
    expect(computeInboxExpiry(ending, now).toISOString()).toBe("2026-12-15T10:30:00.000Z");
  });
});

describe("noms d'adresse personnalisés", () => {
  it("accepte les noms valides", () => {
    for (const v of ["awa", "mon.alias", "test-app_42", "a1b"]) expect(validateLocalPart(v), v).toBe("ok");
  });
  it("refuse les noms invalides ou réservés", () => {
    for (const v of ["ab", ".abc", "abc.", "a..b", "a b", "é-t-é", "x".repeat(41), "abc+tag"]) {
      expect(validateLocalPart(v), v).toBe("invalid_local_part");
    }
    for (const v of ["admin", "postmaster", "abuse", "noreply", "contact"]) {
      expect(validateLocalPart(v), v).toBe("reserved_local_part");
    }
  });
});
