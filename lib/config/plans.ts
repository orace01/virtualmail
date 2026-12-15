/**
 * Limites par niveau d'offre. Appliquées exclusivement côté serveur.
 *
 * ⚠ VALEURS PROPOSÉES, À VALIDER par le propriétaire du projet avant la mise en ligne.
 *   Seule la durée du gratuit (30 minutes) vient du cahier des charges.
 *   Les prix ne sont PAS ici : ils sont en base (table `products`), vides tant
 *   qu'ils n'ont pas été fixés, ce qui rend les offres payantes non achetables.
 */

export const PLAN_TIERS = ["free", "pass", "pro"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export interface PlanLimits {
  /** Durée de vie maximale d'une boîte, plafonnée par la fin du droit payant actif. */
  inboxTtlSeconds: number;
  /** Boîtes actives simultanées par session ou compte. */
  maxActiveInboxes: number;
  /** Créations de boîtes par heure, par session ou compte. */
  inboxCreatesPerHour: number;
  /** Messages conservés par boîte ; au-delà, les nouveaux messages sont refusés. */
  maxMessagesPerInbox: number;
  /** Accès aux domaines réservés aux offres payantes (`domains.is_private`). */
  privateDomains: boolean;
  /** Choix du préfixe de l'adresse (alias personnalisé). */
  customLocalPart: boolean;
  /** Accès à l'API /api/v1. */
  apiAccess: boolean;
  /** Requêtes API par minute et par clé (0 = pas d'API). */
  apiRequestsPerMinute: number;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const PLAN_LIMITS: Readonly<Record<PlanTier, Readonly<PlanLimits>>> = {
  free: {
    inboxTtlSeconds: 30 * MINUTE,
    maxActiveInboxes: 3,
    inboxCreatesPerHour: 10,
    maxMessagesPerInbox: 30,
    privateDomains: false,
    customLocalPart: false,
    apiAccess: false,
    apiRequestsPerMinute: 0,
  },
  pass: {
    inboxTtlSeconds: 7 * DAY,
    maxActiveInboxes: 20,
    inboxCreatesPerHour: 30,
    maxMessagesPerInbox: 200,
    privateDomains: true,
    customLocalPart: true,
    apiAccess: false,
    apiRequestsPerMinute: 0,
  },
  pro: {
    inboxTtlSeconds: 30 * DAY,
    maxActiveInboxes: 100,
    inboxCreatesPerHour: 120,
    maxMessagesPerInbox: 1000,
    privateDomains: true,
    customLocalPart: true,
    apiAccess: true,
    apiRequestsPerMinute: 60,
  },
};

/** Limites indépendantes de l'offre (anti-abus). À valider. */
export const ABUSE_LIMITS = {
  /** Créations de boîtes par heure et par IP (pseudonymisée), toutes sessions confondues. */
  inboxCreatesPerHourPerIp: 10,
} as const;

/**
 * Produits achetables. Le prix et l'activation sont en base, jamais ici.
 * Pas de remboursement (décision du 2026-12-15) : renonciation expresse au droit
 * de rétractation recueillie avant paiement — point à faire valider juridiquement.
 */
export const PRODUCT_DEFINITIONS = [
  { code: "pass_24h", name: "Pass 24 h", tier: "pass", durationSeconds: 1 * DAY },
  { code: "pass_7d", name: "Pass 7 jours", tier: "pass", durationSeconds: 7 * DAY },
  { code: "pro_30d", name: "Pro 30 jours", tier: "pro", durationSeconds: 30 * DAY },
] as const satisfies ReadonlyArray<{
  code: string;
  name: string;
  tier: Exclude<PlanTier, "free">;
  durationSeconds: number;
}>;
