import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { sendRenewalReminders } from "@/lib/domain/reminders";
import { testOutbox } from "@/lib/resend";
import { grantEntitlement, newUserSession } from "./helpers/http";

const mailsFor = (email: string) => testOutbox.filter((m) => m.to === email);

describe("rappel de fin d'offre Pro", () => {
  it("prévient une seule fois, uniquement à l'approche de la fin et sans renouvellement", async () => {
    const ending = await newUserSession();
    await grantEntitlement({ userId: ending.user.id }, "pro", 48);
    const renewed = await newUserSession();
    await grantEntitlement({ userId: renewed.user.id }, "pro", 48);
    await grantEntitlement({ userId: renewed.user.id }, "pro", 30 * 24);
    const far = await newUserSession();
    await grantEntitlement({ userId: far.user.id }, "pro", 10 * 24);

    await sendRenewalReminders(getDb());
    await sendRenewalReminders(getDb());

    expect(mailsFor(ending.user.email)).toHaveLength(1);
    expect(mailsFor(ending.user.email)[0].text).toContain("aucun prélèvement automatique");
    expect(mailsFor(renewed.user.email)).toHaveLength(0);
    expect(mailsFor(far.user.email)).toHaveLength(0);
    const [row] = await getDb().select().from(s.entitlements).where(eq(s.entitlements.ownerUserId, ending.user.id));
    expect(row.reminderSentAt).toBeInstanceOf(Date);
  });
});
