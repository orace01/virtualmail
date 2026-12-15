/**
 * Schéma PostgreSQL (Drizzle ORM).
 *
 * Principes :
 * - Les jetons (session, connexion, clés API) ne sont stockés que sous forme de hash.
 * - L'idempotence repose sur des contraintes d'unicité en base, pas sur du code applicatif.
 * - Une boîte appartient à UNE session anonyme OU à UN compte (CHECK).
 * - Une adresse attribuée n'est jamais réattribuée à quelqu'un d'autre (`used_addresses`).
 * - Aucun secret ni corps de message dans `audit_log`, `webhook_events` ou `abuse_reports`.
 */
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => tstz("created_at").notNull().defaultNow();

// ---------------------------------------------------------------------------
// Énumérations
// ---------------------------------------------------------------------------

export const planTier = pgEnum("plan_tier", ["free", "pass", "pro"]);
export const userStatus = pgEnum("user_status", ["active", "suspended"]);
export const inboxStatus = pgEnum("inbox_status", ["active", "suspended"]);
export const inboxSource = pgEnum("inbox_source", ["web", "api"]);
export const loginTokenPurpose = pgEnum("login_token_purpose", ["login", "claim_purchase"]);
/** `created` : ligne locale créée, appel Mepaye pas encore abouti. Les autres reprennent `payment_status`. */
export const transactionStatus = pgEnum("transaction_status", [
  "created",
  "pending",
  "paid",
  "failed",
  "cancelled",
  "refunded",
  "expired",
]);
export const entitlementStatus = pgEnum("entitlement_status", ["active", "revoked"]);
export const abuseCategory = pgEnum("abuse_category", ["spam", "phishing", "fraud", "illegal", "other"]);
export const abuseReportStatus = pgEnum("abuse_report_status", ["open", "actioned", "dismissed"]);

// ---------------------------------------------------------------------------
// Comptes et sessions
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    status: userStatus("status").notNull().default("active"),
    suspendedAt: tstz("suspended_at"),
    createdAt: createdAt(),
  },
  (t) => [check("users_email_lower", sql`${t.email} = lower(${t.email})`)],
);

/** Session navigateur. `user_id` nul = session anonyme. Seul le hash du jeton est stocké. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    lastSeenAt: tstz("last_seen_at").notNull().defaultNow(),
    expiresAt: tstz("expires_at").notNull(),
    revokedAt: tstz("revoked_at"),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

/** Lien magique (connexion ou récupération d'achat) : usage unique, courte durée. */
export const loginTokens = pgTable(
  "login_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    email: text("email").notNull(),
    purpose: loginTokenPurpose("purpose").notNull(),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id").references(() => transactions.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: tstz("expires_at").notNull(),
    usedAt: tstz("used_at"),
  },
  (t) => [
    index("login_tokens_expires_idx").on(t.expiresAt),
    check("login_tokens_email_lower", sql`${t.email} = lower(${t.email})`),
  ],
);

// ---------------------------------------------------------------------------
// Domaines, boîtes, messages
// ---------------------------------------------------------------------------

export const domains = pgTable(
  "domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    /** Réservé aux offres payantes. */
    isPrivate: boolean("is_private").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [check("domains_name_lower", sql`${t.name} = lower(${t.name})`)],
);

export const inboxes = pgTable(
  "inboxes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    localPart: text("local_part").notNull(),
    domainId: uuid("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "restrict" }),
    /** Adresse complète en minuscules. */
    address: text("address").notNull().unique(),
    ownerSessionId: uuid("owner_session_id").references(() => sessions.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    tier: planTier("tier").notNull(),
    isCustom: boolean("is_custom").notNull().default(false),
    source: inboxSource("source").notNull().default("web"),
    status: inboxStatus("status").notNull().default("active"),
    createdAt: createdAt(),
    expiresAt: tstz("expires_at").notNull(),
  },
  (t) => [
    index("inboxes_owner_session_idx").on(t.ownerSessionId),
    index("inboxes_owner_user_idx").on(t.ownerUserId),
    index("inboxes_expires_idx").on(t.expiresAt),
    index("inboxes_domain_idx").on(t.domainId),
    check("inboxes_one_owner", sql`num_nonnulls(${t.ownerSessionId}, ${t.ownerUserId}) = 1`),
    check("inboxes_address_lower", sql`${t.address} = lower(${t.address})`),
    check("inboxes_local_part_lower", sql`${t.localPart} = lower(${t.localPart})`),
    check("inboxes_expiry_after_creation", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

/**
 * Registre permanent des adresses déjà attribuées (hash SHA-256 de l'adresse en minuscules).
 * Empêche qu'un nouveau titulaire reçoive les e-mails destinés à l'ancien.
 * Seul le même compte (`owner_user_id`) peut réutiliser l'adresse.
 */
export const usedAddresses = pgTable("used_addresses", {
  addressHash: text("address_hash").primaryKey(),
  ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export interface AttachmentMeta {
  filename: string | null;
  mimeType: string;
  size: number;
}

/** Lien extrait à la réception (depuis le HTML d'origine, avant nettoyage). */
export interface StoredLink {
  url: string;
  host: string;
  likelyAction: boolean;
  deceptiveText: string | null;
}

export interface AuthResults {
  spf?: string;
  dkim?: string;
  dmarc?: string;
}

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inboxId: uuid("inbox_id")
      .notNull()
      .references(() => inboxes.id, { onDelete: "cascade" }),
    /** Clé d'idempotence calculée par le Worker (docs/cloudflare-email-worker.md §2.3). */
    dedupKey: text("dedup_key").notNull(),
    envelopeFrom: text("envelope_from").notNull(),
    fromAddress: text("from_address"),
    fromName: text("from_name"),
    subject: text("subject"),
    sentAt: tstz("sent_at"),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    textBody: text("text_body"),
    /** HTML déjà nettoyé côté serveur. Le HTML brut n'est jamais stocké. */
    htmlSanitized: text("html_sanitized"),
    truncated: boolean("truncated").notNull().default(false),
    attachments: jsonb("attachments").$type<AttachmentMeta[]>().notNull().default([]),
    links: jsonb("links").$type<StoredLink[]>().notNull().default([]),
    authResults: jsonb("auth_results").$type<AuthResults | null>(),
    sizeBytes: integer("size_bytes").notNull(),
    readAt: tstz("read_at"),
    expiresAt: tstz("expires_at").notNull(),
  },
  (t) => [
    uniqueIndex("messages_inbox_dedup_uq").on(t.inboxId, t.dedupKey),
    index("messages_inbox_received_idx").on(t.inboxId, t.receivedAt.desc()),
    index("messages_expires_idx").on(t.expiresAt),
    check("messages_size_non_negative", sql`${t.sizeBytes} >= 0`),
  ],
);

// ---------------------------------------------------------------------------
// Offres, paiements, droits
// ---------------------------------------------------------------------------

/** Produits achetables. `price_minor` nul = non achetable (prix non fixé). */
export const products = pgTable(
  "products",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    tier: planTier("tier").notNull(),
    priceMinor: integer("price_minor"),
    currency: char("currency", { length: 3 }).notNull().default("EUR"),
    durationSeconds: integer("duration_seconds").notNull(),
    isActive: boolean("is_active").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("products_price_positive", sql`${t.priceMinor} IS NULL OR ${t.priceMinor} > 0`),
    check("products_currency_upper", sql`${t.currency} = upper(${t.currency})`),
    check("products_duration_positive", sql`${t.durationSeconds} > 0`),
    check("products_paid_tier", sql`${t.tier} <> 'free'`),
    check("products_active_needs_price", sql`NOT ${t.isActive} OR ${t.priceMinor} IS NOT NULL`),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull().default("mepaye"),
    productCode: text("product_code")
      .notNull()
      .references(() => products.code, { onDelete: "restrict" }),
    ownerSessionId: uuid("owner_session_id").references(() => sessions.id, { onDelete: "set null" }),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Pour le lien de récupération d'achat. Donnée personnelle : durée de conservation à définir. */
    buyerEmail: text("buyer_email"),
    amountMinor: integer("amount_minor").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    /** Envoyée à Mepaye dans l'en-tête Idempotency-Key. */
    idempotencyKey: uuid("idempotency_key").notNull().unique().defaultRandom(),
    /** Envoyée à Mepaye dans `externalReference`. */
    externalReference: text("external_reference").notNull().unique(),
    providerPaymentId: text("provider_payment_id").unique(),
    status: transactionStatus("status").notNull().default("created"),
    isTest: boolean("is_test"),
    /** Horodatage de la renonciation expresse au droit de rétractation (obligatoire avant paiement). */
    withdrawalWaiverAt: tstz("withdrawal_waiver_at").notNull(),
    createdAt: createdAt(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
    paidAt: tstz("paid_at"),
    lastCheckedAt: tstz("last_checked_at"),
    checkCount: integer("check_count").notNull().default(0),
  },
  (t) => [
    index("transactions_status_created_idx").on(t.status, t.createdAt),
    index("transactions_owner_user_idx").on(t.ownerUserId),
    index("transactions_owner_session_idx").on(t.ownerSessionId),
    check("transactions_amount_positive", sql`${t.amountMinor} > 0`),
  ],
);

/** Droit payant actif. Un paiement crée au plus un droit (`source_transaction_id` unique). */
export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tier: planTier("tier").notNull(),
    productCode: text("product_code")
      .notNull()
      .references(() => products.code, { onDelete: "restrict" }),
    ownerSessionId: uuid("owner_session_id").references(() => sessions.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    sourceTransactionId: uuid("source_transaction_id")
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: "restrict" }),
    startsAt: tstz("starts_at").notNull(),
    endsAt: tstz("ends_at").notNull(),
    status: entitlementStatus("status").notNull().default("active"),
    revokedAt: tstz("revoked_at"),
    revokedReason: text("revoked_reason"),
    /** Rappel de fin de période envoyé (offre Pro, sans reconduction automatique). */
    reminderSentAt: tstz("reminder_sent_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("entitlements_owner_user_idx").on(t.ownerUserId, t.endsAt),
    index("entitlements_owner_session_idx").on(t.ownerSessionId, t.endsAt),
    check("entitlements_one_owner", sql`num_nonnulls(${t.ownerSessionId}, ${t.ownerUserId}) = 1`),
    check("entitlements_period", sql`${t.endsAt} > ${t.startsAt}`),
    check("entitlements_paid_tier", sql`${t.tier} <> 'free'`),
  ],
);

/** Livraisons de webhooks déjà reçues (dédoublonnage). Pas de payload ni de signature stockés. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    deliveryId: text("delivery_id").notNull(),
    eventType: text("event_type").notNull(),
    providerPaymentId: text("provider_payment_id"),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    processedAt: tstz("processed_at"),
    outcome: text("outcome"),
  },
  (t) => [uniqueIndex("webhook_events_delivery_uq").on(t.provider, t.deliveryId)],
);

// ---------------------------------------------------------------------------
// API, limites, abus, audit
// ---------------------------------------------------------------------------

/** Clé API : affichée une seule fois, seul son hash est stocké. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Début non secret de la clé, pour l'identifier dans l'interface. */
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    createdAt: createdAt(),
    lastUsedAt: tstz("last_used_at"),
    revokedAt: tstz("revoked_at"),
  },
  (t) => [index("api_keys_user_idx").on(t.userId)],
);

/** Compteurs à fenêtre fixe. `bucket` ne contient que des identifiants pseudonymisés. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    bucket: text("bucket").notNull(),
    windowStart: tstz("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.bucket, t.windowStart] }),
    index("rate_limits_window_idx").on(t.windowStart),
  ],
);

export const abuseReports = pgTable(
  "abuse_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inboxId: uuid("inbox_id").references(() => inboxes.id, { onDelete: "set null" }),
    address: text("address").notNull(),
    category: abuseCategory("category").notNull(),
    details: text("details"),
    reporterSessionId: uuid("reporter_session_id").references(() => sessions.id, { onDelete: "set null" }),
    reporterUserId: uuid("reporter_user_id").references(() => users.id, { onDelete: "set null" }),
    reporterEmail: text("reporter_email"),
    status: abuseReportStatus("status").notNull().default("open"),
    createdAt: createdAt(),
    reviewedAt: tstz("reviewed_at"),
  },
  (t) => [
    index("abuse_reports_status_idx").on(t.status, t.createdAt),
    check("abuse_reports_details_len", sql`${t.details} IS NULL OR length(${t.details}) <= 2000`),
  ],
);

/** Journal d'audit minimal : jamais de secret, de jeton ni de contenu de message dans `meta`. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: jsonb("meta").$type<Record<string, string | number | boolean | null>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Domain = typeof domains.$inferSelect;
export type Inbox = typeof inboxes.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Entitlement = typeof entitlements.$inferSelect;
export type ApiKey = typeof apiKeys.$inferSelect;
