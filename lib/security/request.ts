import "server-only";
import { requireEnv, getEnv } from "@/lib/config/env";
import { hmacSha256Hex } from "./crypto";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Lit le corps de la requête en s'arrêtant dès que `maxBytes` est dépassé (ne fait pas confiance à Content-Length). */
export async function readBodyLimited(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "payload_too_large", "Corps de requête trop volumineux.");
  }
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, "payload_too_large", "Corps de requête trop volumineux.");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new HttpError(400, "invalid_encoding", "Le corps doit être encodé en UTF-8.");
  }
}

/** Lit un corps JSON borné. Un corps vide donne `{}` si `allowEmpty`. */
export async function readJson(
  request: Request,
  maxBytes: number,
  { allowEmpty = false }: { allowEmpty?: boolean } = {},
): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  const bytes = await readBodyLimited(request, maxBytes);
  if (bytes.byteLength === 0 && allowEmpty) return {};
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    throw new HttpError(415, "unsupported_media_type", "Content-Type application/json attendu.");
  }
  try {
    return JSON.parse(decodeUtf8(bytes));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "invalid_json", "JSON invalide.");
  }
}

export function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!cookies.has(name)) {
      try {
        cookies.set(name, decodeURIComponent(value));
      } catch {
        // valeur mal encodée : ignorée
      }
    }
  }
  return cookies;
}

/**
 * Protection CSRF des routes authentifiées par cookie qui modifient des données.
 * Le navigateur envoie toujours `Origin` sur un POST/DELETE émis par fetch ; il doit
 * correspondre à l'origine du site. `Sec-Fetch-Site: cross-site` est refusé.
 */
export function assertSameOrigin(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") {
    throw new HttpError(403, "forbidden_origin", "Requête inter-sites refusée.");
  }
  const origin = request.headers.get("origin");
  if (!origin) throw new HttpError(403, "forbidden_origin", "En-tête Origin manquant.");
  const allowed = new Set([new URL(request.url).origin, new URL(getEnv().APP_URL).origin]);
  if (!allowed.has(origin)) throw new HttpError(403, "forbidden_origin", "Origine non autorisée.");
}

/**
 * IP du client. Sur Vercel, `x-real-ip` / `x-forwarded-for` sont fixés par la plateforme.
 * Hors d'un proxy de confiance, ces en-têtes sont falsifiables : ne servent qu'à la limitation de débit.
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** IP pseudonymisée (HMAC) : jamais stockée ni journalisée en clair. */
export function hashIp(ip: string): string {
  return hmacSha256Hex(requireEnv("HASH_SECRET"), `ip:${ip}`).slice(0, 32);
}

/** Pseudonyme stable d'un identifiant (ex. e-mail) pour les compteurs : jamais la valeur en clair. */
export function hashIdentifier(kind: string, value: string): string {
  return hmacSha256Hex(requireEnv("HASH_SECRET"), `${kind}:${value}`).slice(0, 32);
}
