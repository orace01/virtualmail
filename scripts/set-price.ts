/**
 * Fixe le prix d'une offre et l'active (ou la désactive).
 *
 *   pnpm price:set <code> <montant en unités mineures> [--currency EUR] --unites-confirmees
 *   pnpm price:set <code> --disable
 *
 * `--unites-confirmees` atteste que les points M1 (devise acceptée) et M2 (valeur d'une unité
 * mineure) de docs/mepaye-api.md ont été vérifiés par un paiement TEST. Une erreur d'unité
 * ferait facturer cent fois trop ou trop peu.
 */
import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import { formatAmount } from "../lib/format";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: console.error });

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(name);
  const currencyIndex = args.indexOf("--currency");
  const currency = currencyIndex >= 0 ? (args[currencyIndex + 1] ?? "") : "EUR";
  const positional = args.filter((a, i) => !a.startsWith("--") && (currencyIndex < 0 || i !== currencyIndex + 1));
  const [code, amount] = positional;
  const usage = "Usage : pnpm price:set <code> <unités mineures> [--currency EUR] --unites-confirmees | <code> --disable";
  if (!code) throw new Error(usage);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Variable d'environnement manquante : DATABASE_URL");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  try {
    let values: Partial<typeof schema.products.$inferInsert>;
    if (flag("--disable")) {
      values = { isActive: false };
    } else {
      const priceMinor = Number(amount);
      // Minimum documenté par Mepaye : 100 unités mineures.
      if (!Number.isInteger(priceMinor) || priceMinor < 100) throw new Error(`Montant invalide (entier ≥ 100). ${usage}`);
      if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Devise invalide (code ISO 4217).");
      if (!flag("--unites-confirmees")) {
        throw new Error(
          `Refusé : vérifiez d'abord M1 et M2 (docs/mepaye-api.md) par un paiement test, puis ajoutez --unites-confirmees. ` +
            `Lecture supposée de ${priceMinor} : ${formatAmount(priceMinor, currency)}.`,
        );
      }
      values = { priceMinor, currency, isActive: true };
    }
    const [updated] = await db
      .update(schema.products)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.products.code, code))
      .returning();
    if (!updated) throw new Error("Offre inconnue. Lancez d'abord pnpm db:seed.");
    const price = updated.priceMinor === null ? "sans prix" : formatAmount(updated.priceMinor, updated.currency);
    console.log(`${updated.code} : ${price}, ${updated.isActive ? "en vente" : "désactivée"}.`);
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "Erreur inconnue");
  process.exit(1);
});
