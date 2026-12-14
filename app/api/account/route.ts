import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { clearSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { deleteAccount, getAccountOverview } from "@/lib/domain/account";
import { handleRouteError, json } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { assertSameOrigin, readJson } from "@/lib/security/request";

const deleteSchema = z.strictObject({ confirm: z.literal("SUPPRIMER") });

export async function GET(request: Request) {
  try {
    const db = getDb();
    const { user } = await requireUser(db, request);
    return json(await getAccountOverview(db, user));
  } catch (err) {
    return handleRouteError(err, "account:get");
  }
}

/** Suppression définitive du compte (confirmation explicite exigée). */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    deleteSchema.parse(await readJson(request, 512));
    const db = getDb();
    const { user } = await requireUser(db, request);
    await deleteAccount(db, user);
    logEvent("info", "account_deleted", { userId: user.id });
    const response = json({ status: "deleted" });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    return handleRouteError(err, "account:delete");
  }
}
