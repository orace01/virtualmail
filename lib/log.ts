/**
 * Journal structuré expurgé.
 * Règle : ne jamais passer de corps d'e-mail, de jeton, de clé, de secret, d'adresse e-mail ni d'IP.
 * Filet de sécurité : toute clé dont le nom évoque une donnée sensible est masquée.
 */
type Field = string | number | boolean | null | undefined;

const SENSITIVE_SUBSTRINGS = [
  "secret", "token", "password", "passwd", "authorization", "cookie", "body", "html",
  "text", "otp", "email", "address", "signature", "apikey", "api_key",
];

export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_SUBSTRINGS.some((s) => lower.includes(s))) return true;
  if (lower === "ip" || /(^|_)ip(_|$)/.test(lower) || key.endsWith("Ip")) return true;
  if (lower === "key" || key.endsWith("Key")) return true;
  return false;
}

export function logEvent(level: "info" | "warn" | "error", event: string, fields: Record<string, Field> = {}): void {
  const safe: Record<string, Field> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (isSensitiveKey(k)) safe[k] = "[masqué]";
    else safe[k] = typeof v === "string" ? v.slice(0, 200) : v;
  }
  const line = JSON.stringify({ level, event, ...safe, at: new Date().toISOString() });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

/** Message d'erreur sûr à journaliser (nom + message tronqué, sans pile ni objet). */
export function errorSummary(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`.slice(0, 200);
  return "erreur inconnue";
}
