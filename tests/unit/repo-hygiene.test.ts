import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

function isIgnored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", "--no-index", path], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("hygiène du dépôt", () => {
  it(".env.example ne contient aucune valeur", () => {
    const assignments = read(".env.example")
      .split(/\r?\n/)
      .filter((line) => /^\s*[A-Z0-9_]+\s*=/.test(line));
    expect(assignments.length).toBeGreaterThan(0);
    for (const line of assignments) {
      expect(line, `valeur présente dans .env.example : ${line.split("=")[0]}`).toMatch(/^\s*[A-Z0-9_]+=\s*$/);
    }
  });

  it(".env.example déclare les secrets attendus, jamais en NEXT_PUBLIC_", () => {
    const content = read(".env.example");
    for (const key of [
      "DATABASE_URL",
      "INBOUND_WEBHOOK_SECRET",
      "MEPAYE_WEBHOOK_SECRET",
      "CRON_SECRET",
      "MEPAYE_API_KEY",
      "RESEND_API_KEY",
    ]) {
      expect(content).toMatch(new RegExp(`^${key}=$`, "m"));
    }
    expect(content).not.toMatch(/^NEXT_PUBLIC_/m);
  });

  it("Git ignore les fichiers d'environnement et de secrets", () => {
    for (const path of [
      ".env",
      ".env.local",
      ".env.production.local",
      ".env.development",
      ".dev.vars",
      "node_modules/x.js",
      ".next/x",
      "cle.pem",
      "certificat.key",
      ".vercel/project.json",
    ]) {
      expect(isIgnored(path), path).toBe(true);
    }
    expect(isIgnored(".env.example")).toBe(false);
  });
});
