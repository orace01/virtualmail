import "server-only";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { getSiteConfig } from "@/lib/config/site";
import type { Database } from "@/lib/db/client";
import { entitlements, users } from "@/lib/db/schema";
import { formatDateLong } from "@/lib/format";
import { errorSummary, logEvent } from "@/lib/log";
import { renderEmail, sendTransactionalEmail } from "@/lib/resend";

export const REMINDER_BEFORE_MS = 3 * 24 * 3600_000;
const BATCH = 50;

/**
 * Prévient une fois, trois jours avant la fin d'une période Pro non renouvelée.
 * Marqué seulement après un envoi réussi ; la clé d'idempotence évite les doublons.
 */
export async function sendRenewalReminders(db: Database, now = new Date()): Promise<number> {
  const due = await db
    .select({ id: entitlements.id, endsAt: entitlements.endsAt, email: users.email })
    .from(entitlements)
    .innerJoin(users, eq(users.id, entitlements.ownerUserId))
    .where(
      and(
        eq(entitlements.tier, "pro"),
        eq(entitlements.status, "active"),
        eq(users.status, "active"),
        isNull(entitlements.reminderSentAt),
        gt(entitlements.endsAt, now),
        lte(entitlements.endsAt, new Date(now.getTime() + REMINDER_BEFORE_MS)),
        sql`NOT EXISTS (SELECT 1 FROM entitlements later WHERE later.owner_user_id = ${entitlements.ownerUserId}
              AND later.tier = 'pro' AND later.status = 'active' AND later.ends_at > ${entitlements.endsAt})`,
      ),
    )
    .limit(BATCH);

  const site = getSiteConfig();
  let sent = 0;
  for (const row of due) {
    const { text, html } = renderEmail({
      siteName: site.name,
      title: "Votre offre Pro se termine bientôt",
      paragraphs: [
        `Votre période Pro prend fin le ${formatDateLong(row.endsAt)}.`,
        "Il n'y a aucun prélèvement automatique : sans nouvel achat, l'accès à l'API s'arrêtera à cette date.",
      ],
      action: { label: "Voir les offres", url: new URL("/tarifs", site.url).toString() },
      footer: "Message lié à votre achat.",
    });
    try {
      await sendTransactionalEmail({
        to: row.email,
        subject: `${site.name} : votre offre Pro se termine bientôt`,
        text,
        html,
        idempotencyKey: `renew-${row.id}`,
      });
      await db.update(entitlements).set({ reminderSentAt: now }).where(eq(entitlements.id, row.id));
      sent++;
    } catch (err) {
      logEvent("warn", "renewal_reminder_failed", { entitlementId: row.id, detail: errorSummary(err) });
    }
  }
  return sent;
}
