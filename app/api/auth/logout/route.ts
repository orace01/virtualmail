import { eq } from "drizzle-orm";
import { clearSessionCookie, getCurrentSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { sessions } from "@/lib/db/schema";
import { handleRouteError, json } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security/request";

/** Déconnexion : la session est révoquée côté serveur et le cookie effacé. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const db = getDb();
    const current = await getCurrentSession(db, request);
    if (current) await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, current.session.id));
    const response = json({ status: "signed_out" });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    return handleRouteError(err, "auth:logout");
  }
}
