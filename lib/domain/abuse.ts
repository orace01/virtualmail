import "server-only";
import { eq } from "drizzle-orm";
import type { CurrentSession } from "@/lib/auth/session";
import type { Database } from "@/lib/db/client";
import { abuseReports, inboxes } from "@/lib/db/schema";
import { logEvent } from "@/lib/log";

export const ABUSE_CATEGORIES = ["spam", "phishing", "fraud", "illegal", "other"] as const;

/** Enregistre un signalement. La réponse au public ne dit jamais si l'adresse existe. */
export async function createAbuseReport(
  db: Database,
  input: { address: string; category: (typeof ABUSE_CATEGORIES)[number]; details?: string; email?: string },
  current: CurrentSession | null,
): Promise<void> {
  const address = input.address.trim().toLowerCase();
  const [inbox] = await db.select({ id: inboxes.id }).from(inboxes).where(eq(inboxes.address, address)).limit(1);
  const [report] = await db
    .insert(abuseReports)
    .values({
      inboxId: inbox?.id ?? null,
      address,
      category: input.category,
      details: input.details || null,
      reporterEmail: input.email || null,
      reporterSessionId: current?.session.id ?? null,
      reporterUserId: current?.user?.id ?? null,
    })
    .returning({ id: abuseReports.id });
  logEvent("info", "abuse_report_received", { reportId: report.id, category: input.category });
}
