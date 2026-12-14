import { getDb } from "@/lib/db/client";
import { cleanupExpired } from "@/lib/domain/cleanup";
import { handleRouteError, json } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { assertCronAuthorized } from "@/lib/security/cron";

async function run(request: Request) {
  try {
    assertCronAuthorized(request);
    const deleted = await cleanupExpired(getDb());
    logEvent("info", "cron_cleanup", deleted);
    return json({ status: "ok", deleted });
  } catch (err) {
    return handleRouteError(err, "cron/cleanup");
  }
}

// GET : Vercel Cron ; POST : Cron Trigger du Worker Cloudflare.
export const GET = run;
export const POST = run;
