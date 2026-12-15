#!/usr/bin/env node
// Crée ou complète .env.local pour le développement local.
// - N'écrase JAMAIS une variable déjà présente (même vide).
// - N'affiche JAMAIS de valeur : seulement les noms des variables ajoutées.
// - Les clés des prestataires (Mepaye, Resend) sont ajoutées vides : à remplir soi-même.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

if (process.env.NODE_ENV === "production") {
  console.error("Refusé : ce script est réservé au développement local.");
  process.exit(1);
}

const file = resolve(process.cwd(), ".env.local");
const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
const presentKeys = new Set(
  existing
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1])
    .filter(Boolean),
);

const secret = () => randomBytes(32).toString("base64url");
const pgPassword = process.env.POSTGRES_PASSWORD || "virtualmail_dev";

const defaults = [
  ["APP_NAME", "VirtualMail"],
  ["APP_URL", "http://localhost:3000"],
  ["DATABASE_URL", `postgres://virtualmail:${pgPassword}@127.0.0.1:54329/virtualmail`],
  ["HASH_SECRET", secret()],
  ["INBOUND_WEBHOOK_SECRET", secret()],
  ["CRON_SECRET", secret()],
  ["MEPAYE_API_KEY", ""],
  ["MEPAYE_WEBHOOK_SECRET", ""],
  ["RESEND_API_KEY", ""],
  ["MAIL_FROM", ""],
];

const toAdd = defaults.filter(([key]) => !presentKeys.has(key));
if (toAdd.length === 0) {
  console.log(".env.local est déjà complet : rien à ajouter.");
  process.exit(0);
}

const block =
  (existing && !existing.endsWith("\n") ? "\n" : "") +
  `# Ajouté par scripts/setup-dev-env.mjs le ${new Date().toISOString()}\n` +
  toAdd.map(([k, v]) => `${k}=${v}`).join("\n") +
  "\n";

if (existing) appendFileSync(file, block, { mode: 0o600 });
else writeFileSync(file, block, { mode: 0o600 });

console.log(`.env.local : ${toAdd.length} variable(s) ajoutée(s) (valeurs non affichées) :`);
for (const [k, v] of toAdd) console.log(`  - ${k}${v === "" ? " (vide, à remplir)" : ""}`);
