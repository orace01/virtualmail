/**
 * Envoie un e-mail SIMULÉ au webhook entrant d'un serveur de DÉVELOPPEMENT local,
 * exactement comme le ferait le Cloudflare Email Worker (contrat v1, en-tête x-webhook-secret).
 *
 * Usage : pnpm simulate:email <adresse> [code|html|phishing]
 * Refuse toute URL qui n'est pas localhost. N'affiche jamais le secret.
 */
import { loadEnvConfig } from "@next/env";
import { SIMULATION_PRESETS, buildSimulatedPayload, type SimulationPreset } from "../lib/inbound/simulated";

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

async function main() {
  const [to, presetArg = "code"] = process.argv.slice(2);
  if (!to) throw new Error("Usage : pnpm simulate:email <adresse> [code|html|phishing]");
  if (!SIMULATION_PRESETS.includes(presetArg as SimulationPreset)) throw new Error(`Modèle inconnu : ${presetArg}`);

  const appUrl = new URL(process.env.APP_URL ?? "http://localhost:3000");
  if (!["localhost", "127.0.0.1"].includes(appUrl.hostname)) {
    throw new Error("Refusé : le simulateur ne vise qu'un serveur local.");
  }
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) throw new Error("INBOUND_WEBHOOK_SECRET manquant dans .env.local (pnpm setup:env)");

  const response = await fetch(new URL("/api/webhooks/inbound", appUrl), {
    method: "POST",
    headers: { "content-type": "application/json", "x-webhook-secret": secret },
    body: JSON.stringify(buildSimulatedPayload(to.toLowerCase(), presetArg as SimulationPreset)),
  });
  const body = await response.text();
  console.log(`HTTP ${response.status} ${body}`);
  if (!response.ok) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "erreur inconnue");
  process.exit(1);
});
