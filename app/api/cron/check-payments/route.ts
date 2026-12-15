import { getEnv } from "@/lib/config/env";
import { getDb } from "@/lib/db/client";
import { checkPayments } from "@/lib/domain/payments";
import { sendRenewalReminders } from "@/lib/domain/reminders";
import { handleRouteError, json } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { assertCronAuthorized } from "@/lib/security/cron";

async function run(request: Request) {
  try {
    assertCronAuthorized(request);
    const db = getDb();
    const reminders = await sendRenewalReminders(db);
    if (!getEnv().MEPAYE_API_KEY) return json({ status: "skipped", reason: "payments_not_configured", reminders });
    const result = { ...(await checkPayments(db)), reminders };
    logEvent("info", "cron_check_payments", result);
    return json({ status: "ok", ...result });
  } catch (err) {
    return handleRouteError(err, "cron/check-payments");
  }
}

// GET : Vercel Cron ; POST : Cron Trigger du Worker Cloudflare.
export const GET = run;
export const POST = run;
