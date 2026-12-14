import { randomBytes } from "node:crypto";
import { createSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { uniq } from "./db";

export const BASE = "http://localhost:3000";
export const COOKIE = "vm_session";

export interface RequestOptions {
  method?: string;
  token?: string | null;
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
  origin?: string | null;
  ip?: string;
}

/** Construit une requête comme le ferait le navigateur (Origin du site par défaut pour les mutations). */
export function req(path: string, opts: RequestOptions = {}): Request {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { "x-real-ip": opts.ip ?? randomIp(), ...opts.headers };
  if (opts.token) headers.cookie = `${COOKIE}=${opts.token}`;
  if (method !== "GET" && opts.origin !== null) headers.origin = opts.origin ?? BASE;
  let body = opts.body;
  if (opts.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  }
  return new Request(`${BASE}${path}`, { method, headers, body });
}

export function randomIp(): string {
  const b = randomBytes(4);
  return `10.${b[0]}.${b[1]}.${b[2]}`;
}

export function ctx<T extends Record<string, string>>(params: T) {
  return { params: Promise.resolve(params) } as never;
}

export function tokenFromSetCookie(res: Response): string | null {
  const header = res.headers.get("set-cookie");
  const match = header?.match(new RegExp(`${COOKIE}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function newAnonSession() {
  return createSession(getDb(), null);
}

export async function newUserSession(email = `u-${uniq()}@exemple.test`) {
  const db = getDb();
  const [user] = await db.insert(s.users).values({ email }).returning();
  const { session, token } = await createSession(db, user.id);
  return { user, session, token };
}

export async function ensureDomain(name: string, opts: { isPrivate?: boolean; isActive?: boolean } = {}) {
  const [d] = await getDb()
    .insert(s.domains)
    .values({ name, isPrivate: opts.isPrivate ?? false, isActive: opts.isActive ?? true })
    .onConflictDoUpdate({ target: s.domains.name, set: { isPrivate: opts.isPrivate ?? false, isActive: opts.isActive ?? true } })
    .returning();
  return d;
}

let productCounter = 0;
/** Donne un droit payant actif à un propriétaire (sans passer par le paiement). */
export async function grantEntitlement(
  owner: { sessionId?: string; userId?: string },
  tier: "pass" | "pro",
  hours = 24,
) {
  const db = getDb();
  const code = `test_${tier}_${uniq()}_${productCounter++}`;
  await db.insert(s.products).values({ code, name: code, tier, durationSeconds: hours * 3600, priceMinor: 100, isActive: true });
  const [tx] = await db
    .insert(s.transactions)
    .values({
      productCode: code,
      ownerSessionId: owner.sessionId ?? null,
      ownerUserId: owner.userId ?? null,
      amountMinor: 100,
      currency: "EUR",
      externalReference: `VM-${uniq()}`,
      status: "paid",
      withdrawalWaiverAt: new Date(),
    })
    .returning();
  const now = new Date();
  await db.insert(s.entitlements).values({
    tier,
    productCode: code,
    ownerSessionId: owner.sessionId ?? null,
    ownerUserId: owner.userId ?? null,
    sourceTransactionId: tx.id,
    startsAt: new Date(now.getTime() - 1000),
    endsAt: new Date(now.getTime() + hours * 3600_000),
  });
}
