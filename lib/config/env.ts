import "server-only";
import { z } from "zod";

/**
 * Variables d'environnement serveur.
 *
 * - Les valeurs présentes sont validées (format) dès le premier accès : échec immédiat.
 * - Les valeurs absentes ne bloquent pas le démarrage : chaque fonctionnalité exige
 *   ce dont elle a besoin via `requireEnv()` et refuse de fonctionner sans (fail closed).
 * - Les messages d'erreur ne contiennent jamais les valeurs.
 */

const emptyToUndefined = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : v;

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyToUndefined, schema.optional());

const secret = (min: number) =>
  optional(z.string().min(min, `doit contenir au moins ${min} caractères`));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    VERCEL_ENV: optional(z.enum(["production", "preview", "development"])),

    APP_NAME: z.preprocess(emptyToUndefined, z.string().min(1).max(60).default("VirtualMail")),
    APP_URL: z.preprocess(emptyToUndefined, z.url().default("http://localhost:3000")),

    DATABASE_URL: optional(
      z.string().regex(/^postgres(ql)?:\/\//, "doit être une URL postgres:// ou postgresql://"),
    ),

    HASH_SECRET: secret(32),
    INBOUND_WEBHOOK_SECRET: secret(32),
    CRON_SECRET: secret(32),

    MEPAYE_API_KEY: optional(
      z.string().regex(/^mp_(live|test)_\S+$/, "doit commencer par mp_live_ ou mp_test_"),
    ),
    // Format du secret non documenté par Mepaye (docs/mepaye-api.md, M14) : simple présence.
    MEPAYE_WEBHOOK_SECRET: secret(1),

    RESEND_API_KEY: secret(1),
    MAIL_FROM: optional(z.string().min(3).max(200)),
    /** Adresse publique de contact affichée sur le site (facultative tant qu'elle n'existe pas). */
    CONTACT_EMAIL: optional(z.email()),
  })
  .superRefine((env, ctx) => {
    const url = new URL(env.APP_URL);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (env.NODE_ENV === "production" && url.protocol !== "https:" && !isLocal) {
      ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "doit être en https en production" });
    }
    if (env.VERCEL_ENV === "production" && env.MEPAYE_API_KEY?.startsWith("mp_test_")) {
      ctx.addIssue({
        code: "custom",
        path: ["MEPAYE_API_KEY"],
        message: "une clé de test est interdite sur le déploiement de production",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Noms de variables publiques interdits : un secret ne doit jamais être exposé au navigateur. */
const FORBIDDEN_PUBLIC = /^NEXT_PUBLIC_.*(SECRET|TOKEN|PASSWORD|PRIVATE|API_KEY|DATABASE)/;

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const leaked = Object.keys(source).filter((k) => FORBIDDEN_PUBLIC.test(k));
  if (leaked.length > 0) {
    throw new EnvError(
      `Variables publiques interdites (secret exposé au navigateur) : ${leaked.join(", ")}`,
    );
  }
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Uniquement le nom de la variable et le message : jamais la valeur reçue.
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(env)"} : ${issue.message}`)
      .join("; ");
    throw new EnvError(`Configuration invalide — ${details}`);
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Réservé aux tests. */
export function resetEnvCache(): void {
  cached = undefined;
}

type RequirableKey = {
  [K in keyof Env]-?: undefined extends Env[K] ? K : never;
}[keyof Env];

/** Renvoie la variable ou lève une erreur explicite (sans valeur) si elle est absente. */
export function requireEnv<K extends RequirableKey>(key: K): NonNullable<Env[K]> {
  const value = getEnv()[key];
  if (value === undefined || value === null) {
    throw new EnvError(`Variable d'environnement manquante : ${key}`);
  }
  return value as NonNullable<Env[K]>;
}
