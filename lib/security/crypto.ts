import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Jeton aléatoire cryptographiquement sûr, encodé en base64url (32 octets = 256 bits par défaut). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function hmacSha256Hex(secret: string, value: string | Buffer): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

/**
 * Comparaison en temps constant de deux chaînes de longueurs quelconques :
 * on compare leurs empreintes SHA-256 (toujours 32 octets), ce qui ne révèle pas la longueur.
 */
export function safeEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db) && a.length === b.length;
}

const READABLE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // sans l, o, 0, 1 (ambigus)

/** Chaîne aléatoire uniforme sur un alphabet lisible (rejet des octets biaisés). */
export function randomReadable(length: number, alphabet = READABLE_ALPHABET): string {
  const max = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < max) out += alphabet[byte % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}
