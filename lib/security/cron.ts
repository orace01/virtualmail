import "server-only";
import { requireEnv } from "@/lib/config/env";
import { safeEqual } from "./crypto";
import { HttpError } from "./request";

/** Tâches planifiées : `Authorization: Bearer <CRON_SECRET>` (format aussi utilisé par Vercel Cron). */
export function assertCronAuthorized(request: Request): void {
  const secret = requireEnv("CRON_SECRET");
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/);
  if (!match || !safeEqual(match[1], secret)) {
    throw new HttpError(401, "unauthorized", "Non autorisé.");
  }
}
