import { requireSession } from "@/lib/auth/guards";
import { getDb } from "@/lib/db/client";
import { getOwnedTransaction, reconcileTransaction } from "@/lib/domain/payments";
import { handleRouteError, json, jsonError } from "@/lib/http";
import { errorSummary, logEvent } from "@/lib/log";
import { consumeRateLimit } from "@/lib/security/rate-limit";

/** Intervalle minimal entre deux interrogations de Mepaye pour une même transaction. */
const MIN_CHECK_INTERVAL_MS = 4000;
const REFERENCE_RE = /^VM-[0-9a-f-]{36}$/;

/**
 * État d'un achat, pour la page de retour. Le retour du navigateur n'active rien par lui-même :
 * il déclenche au plus une relecture du paiement auprès de Mepaye.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/checkout/[reference]">) {
  try {
    const { reference } = await ctx.params;
    const db = getDb();
    const current = await requireSession(db, request);
    const limit = await consumeRateLimit(db, `checkout:status:${current.session.id}`, 60, 60);
    if (!limit.allowed) return jsonError(429, "rate_limited", "Trop de requêtes. Patientez un instant.");

    const notFound = () => jsonError(404, "not_found", "Achat introuvable.");
    if (!REFERENCE_RE.test(reference)) return notFound();
    let row = await getOwnedTransaction(db, current, reference);
    if (!row) return notFound();

    const { id, status, lastCheckedAt } = row.transaction;
    const due = !lastCheckedAt || Date.now() - lastCheckedAt.getTime() >= MIN_CHECK_INTERVAL_MS;
    if ((status === "pending" || status === "failed") && due) {
      try {
        await reconcileTransaction(db, id);
      } catch (err) {
        logEvent("warn", "payment_check_failed", { transactionId: id, detail: errorSummary(err) });
      }
      row = (await getOwnedTransaction(db, current, reference)) ?? row;
    }

    return json({
      reference,
      productName: row.productName,
      status: row.transaction.status,
      amountMinor: row.transaction.amountMinor,
      currency: row.transaction.currency,
      signedIn: Boolean(current.user),
    });
  } catch (err) {
    return handleRouteError(err, "checkout:status");
  }
}
