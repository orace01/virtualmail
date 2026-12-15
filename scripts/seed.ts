/**
 * Amorçage idempotent de la base.
 *
 * - Produits : toujours créés s'ils manquent, SANS prix et désactivés. Ne modifie jamais
 *   un produit existant (les prix fixés ne sont pas écrasés).
 * - Domaines de développement (*.test, TLD réservé) : uniquement hors production
 *   et sur une base locale.
 *
 * Usage : pnpm db:seed
 */
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { PRODUCT_DEFINITIONS } from "../lib/config/plans";
import * as schema from "../lib/db/schema";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: console.error });

const DEV_DOMAINS = [
  { name: "boite.test", isPrivate: false },
  { name: "prive.test", isPrivate: true },
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Variable d'environnement manquante : DATABASE_URL");

  const host = new URL(url).hostname;
  const isLocalDb = host === "127.0.0.1" || host === "localhost";
  const isProduction = process.env.NODE_ENV === "production";

  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });

  try {
    const insertedProducts = await db
      .insert(schema.products)
      .values(PRODUCT_DEFINITIONS.map((p) => ({ ...p, priceMinor: null, isActive: false })))
      .onConflictDoNothing({ target: schema.products.code })
      .returning({ code: schema.products.code });
    console.log(`Produits ajoutés : ${insertedProducts.map((p) => p.code).join(", ") || "aucun (déjà présents)"}`);

    if (!isProduction && isLocalDb) {
      const insertedDomains = await db
        .insert(schema.domains)
        .values(DEV_DOMAINS)
        .onConflictDoNothing({ target: schema.domains.name })
        .returning({ name: schema.domains.name });
      console.log(`Domaines de dev ajoutés : ${insertedDomains.map((d) => d.name).join(", ") || "aucun (déjà présents)"}`);
    } else {
      console.log("Domaines de dev ignorés (production ou base distante).");
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error("Échec de l'amorçage :", err instanceof Error ? err.message : "erreur inconnue");
  process.exit(1);
});
