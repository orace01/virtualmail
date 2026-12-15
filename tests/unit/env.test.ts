import { describe, expect, it } from "vitest";
import { EnvError, parseEnv } from "@/lib/config/env";

const base = { NODE_ENV: "test" } as const;

describe("parseEnv", () => {
  it("applique les valeurs par défaut quand rien n'est fourni", () => {
    const env = parseEnv({ ...base });
    expect(env.APP_NAME).toBe("VirtualMail");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("traite une variable vide comme absente", () => {
    const env = parseEnv({ ...base, MEPAYE_API_KEY: "", CRON_SECRET: "   " });
    expect(env.MEPAYE_API_KEY).toBeUndefined();
    expect(env.CRON_SECRET).toBeUndefined();
  });

  it("refuse un secret trop court sans divulguer sa valeur", () => {
    const value = "court-et-secret";
    let error: unknown;
    try {
      parseEnv({ ...base, INBOUND_WEBHOOK_SECRET: value });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(EnvError);
    expect((error as Error).message).toContain("INBOUND_WEBHOOK_SECRET");
    expect((error as Error).message).not.toContain(value);
  });

  it("refuse une clé Mepaye au mauvais format sans la divulguer", () => {
    const value = "sk_live_pas_mepaye_123";
    expect(() => parseEnv({ ...base, MEPAYE_API_KEY: value })).toThrow(/MEPAYE_API_KEY/);
    try {
      parseEnv({ ...base, MEPAYE_API_KEY: value });
    } catch (e) {
      expect((e as Error).message).not.toContain(value);
    }
  });

  it("accepte les clés Mepaye de test et de production", () => {
    expect(parseEnv({ ...base, MEPAYE_API_KEY: "mp_test_abc" }).MEPAYE_API_KEY).toBe("mp_test_abc");
    expect(parseEnv({ ...base, MEPAYE_API_KEY: "mp_live_abc" }).MEPAYE_API_KEY).toBe("mp_live_abc");
  });

  it("interdit une clé de test sur le déploiement Vercel de production", () => {
    expect(() =>
      parseEnv({ NODE_ENV: "production", VERCEL_ENV: "production", APP_URL: "https://exemple.com", MEPAYE_API_KEY: "mp_test_abc" }),
    ).toThrow(/clé de test/);
  });

  it("exige https en production hors localhost", () => {
    expect(() => parseEnv({ NODE_ENV: "production", APP_URL: "http://exemple.com" })).toThrow(/https/);
    expect(() => parseEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3000" })).not.toThrow();
  });

  it("refuse une URL de base de données qui n'est pas PostgreSQL", () => {
    expect(() => parseEnv({ ...base, DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
  });

  it("refuse tout secret exposé via NEXT_PUBLIC_", () => {
    for (const key of [
      "NEXT_PUBLIC_MEPAYE_API_KEY",
      "NEXT_PUBLIC_CRON_SECRET",
      "NEXT_PUBLIC_RESEND_API_KEY",
      "NEXT_PUBLIC_DATABASE_URL",
      "NEXT_PUBLIC_SESSION_TOKEN",
    ]) {
      expect(() => parseEnv({ ...base, [key]: "x" }), key).toThrow(/publiques interdites/);
    }
    // Une clé de site publique (non secrète par nature) reste permise.
    expect(() => parseEnv({ ...base, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x" })).not.toThrow();
  });
});
