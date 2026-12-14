/** Formatage partagé serveur et navigateur (aucune dépendance). */

/**
 * Montant en unités mineures ISO 4217 (centimes pour l'EUR, aucune pour le XOF).
 * L'interprétation de Mepaye pour l'EUR reste à confirmer : docs/mepaye-api.md, M2.
 */
export function formatAmount(amountMinor: number, currency: string): string {
  const formatter = new Intl.NumberFormat("fr-FR", { style: "currency", currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(amountMinor / 10 ** digits);
}

export function formatDuration(seconds: number): string {
  if (seconds % 86400 === 0 && seconds > 86400) return `${seconds / 86400} jours`;
  if (seconds % 3600 === 0 && seconds >= 3600) return `${seconds / 3600} heure${seconds > 3600 ? "s" : ""}`;
  return `${Math.round(seconds / 60)} minutes`;
}
