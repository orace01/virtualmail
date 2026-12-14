/**
 * Payloads d'e-mails SIMULÉS (contrat v1) pour le développement et les tests.
 * Ne sert jamais en production : la route qui l'utilise n'existe que dans le build de dev.
 */
import { createHash, randomBytes } from "node:crypto";
import type { InboundPayload } from "./schema";

export const SIMULATION_PRESETS = ["code", "html", "phishing"] as const;
export type SimulationPreset = (typeof SIMULATION_PRESETS)[number];

export function buildSimulatedPayload(to: string, preset: SimulationPreset = "code"): InboundPayload {
  const code = String(100000 + (randomBytes(4).readUInt32BE() % 900000));
  const base = {
    version: 1 as const,
    dedupKey: createHash("sha256").update(randomBytes(16)).digest("hex"),
    envelope: { from: "bounce@expediteur.example", to },
    messageId: `<${randomBytes(8).toString("hex")}@expediteur.example>`,
    date: new Date().toISOString(),
    truncated: false,
    attachments: [],
    auth: { spf: "pass", dkim: "pass", dmarc: "pass" },
  };

  if (preset === "html") {
    const html = `<div style="font-family:Arial;color:#222"><h1>Bienvenue !</h1>
<p>Merci pour votre inscription à la lettre d'information de démonstration.</p>
<p><img src="https://tracker.example/pixel.gif" width="1" height="1" alt="pixel"></p>
<p><a href="https://app.example/confirm?token=abc123">Confirmer mon inscription</a></p>
<script>alert("ce script ne doit jamais s'exécuter")</script></div>`;
    return {
      ...base,
      from: { address: "newsletter@app.example", name: "Application de démo" },
      subject: "Confirmez votre inscription",
      text: null,
      html,
      rawSize: html.length + 600,
    };
  }

  if (preset === "phishing") {
    const html = `<p>Votre compte sera suspendu. <a href="https://pirate.example/login">https://banque.example/securite</a></p>`;
    return {
      ...base,
      from: { address: "securite@banque-example.test", name: "Service sécurité" },
      subject: "Action requise sur votre compte",
      text: null,
      html,
      rawSize: html.length + 600,
      auth: { spf: "fail", dkim: "none", dmarc: "fail" },
    };
  }

  const text = `Bonjour,\n\nVotre code de vérification est :\n\n${code}\n\nIl expire dans 10 minutes. Ne le communiquez à personne.\nOu cliquez sur ce lien : https://app.example/verify?code=${code}\n`;
  return {
    ...base,
    from: { address: "no-reply@app.example", name: "Application de démo" },
    subject: `${code} est votre code de vérification`,
    text,
    html: null,
    rawSize: text.length + 600,
  };
}
