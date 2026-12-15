import "server-only";
import type { NextResponse } from "next/server";
import { authenticateApiKey, type ApiAuth } from "@/lib/auth/api-key";
import type { Owner } from "@/lib/auth/session";
import { getDb, type Database } from "@/lib/db/client";
import { getOwnedInbox } from "@/lib/domain/inboxes";
import { handleRouteError } from "@/lib/http";
import { HttpError } from "@/lib/security/request";

export interface ApiContext extends ApiAuth {
  db: Database;
  owner: Owner;
}

/**
 * Enveloppe commune de /api/v1 : authentification par clé, offre, limite de débit.
 * Aucun en-tête CORS : la clé est destinée à un serveur, pas à un navigateur.
 */
export async function apiRoute(request: Request, name: string, handler: (context: ApiContext) => Promise<NextResponse>) {
  try {
    const db = getDb();
    const auth = await authenticateApiKey(db, request);
    const response = await handler({ ...auth, db, owner: { kind: "user", userId: auth.userId } });
    for (const [header, value] of Object.entries(auth.headers)) response.headers.set(header, value);
    return response;
  } catch (err) {
    return handleRouteError(err, name);
  }
}

/** Boîte du compte désignée par son adresse ; 404 identique pour « inexistante » et « pas à vous ». */
export async function requireInboxByAddress({ db, owner }: ApiContext, segment: string) {
  let address = segment;
  try {
    address = decodeURIComponent(segment);
  } catch {
    // Séquence d'échappement invalide : aucune boîte ne correspondra.
  }
  const inbox = address.length <= 254 ? await getOwnedInbox(db, owner, { address }) : null;
  if (!inbox) throw new HttpError(404, "inbox_not_found", "Adresse inconnue ou expirée.");
  return inbox;
}
