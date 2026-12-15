/**
 * Bloque un commit ou une intégration continue qui contiendrait un secret.
 *
 *   pnpm exec tsx scripts/check-secrets.ts            fichiers suivis par Git
 *   pnpm exec tsx scripts/check-secrets.ts --staged   fichiers prêts à être commités
 *
 * Les valeurs trouvées ne sont JAMAIS affichées : seulement le fichier, la ligne et le type.
 * Les valeurs factices des tests contiennent « factice » ou « test-» et sont ignorées.
 * Pour l'activer avant chaque commit :
 *   printf '#!/bin/sh\nexec pnpm exec tsx scripts/check-secrets.ts --staged\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PATTERNS: [string, RegExp][] = [
  ["clé Mepaye", /mp_(?:live|test)_[A-Za-z0-9]{12,}/],
  ["clé Resend", /\bre_[A-Za-z0-9]{20,}/],
  ["clé API VirtualMail", /\bvmk_[A-Za-z0-9_-]{43}\b/],
  ["jeton JWT", /\beyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}\./],
  ["clé privée", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["identifiants dans une URL", /\b(?:postgres(?:ql)?|mysql|mongodb):\/\/[^\s:@/'"]+:(?!virtualmail_dev)[^\s@/'"]{6,}@(?!127\.0\.0\.1|localhost)/],
];
const IGNORED_FILES = /(^|\/)(pnpm-lock\.yaml|.*\.(png|ico|jpg|woff2?))$|^tests\/unit\/check-secrets\.test\.ts$/;
const TRACKED_ENV = /(^|\/)\.env(\..*)?$/;

export function findSecrets(text: string): string[] {
  const found: string[] = [];
  text.split("\n").forEach((line, index) => {
    if (/factice|test-/i.test(line)) return;
    for (const [label, pattern] of PATTERNS) if (pattern.test(line)) found.push(`ligne ${index + 1} : ${label}`);
  });
  return found;
}

export function forbiddenFile(path: string): boolean {
  return TRACKED_ENV.test(path) && !path.endsWith(".env.example");
}

function main() {
  const staged = process.argv.includes("--staged");
  const files = execFileSync("git", staged ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"] : ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  const problems: string[] = [];
  for (const file of files) {
    if (forbiddenFile(file)) problems.push(`${file} : fichier d'environnement suivi par Git`);
    if (IGNORED_FILES.test(file)) continue;
    let content: string;
    try {
      content = staged ? execFileSync("git", ["show", `:${file}`], { encoding: "utf8", maxBuffer: 20e6 }) : readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const hit of findSecrets(content)) problems.push(`${file} ${hit}`);
  }
  if (problems.length > 0) {
    console.error(`Secret potentiel détecté (valeurs masquées) :\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`Aucun secret détecté (${files.length} fichiers).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
