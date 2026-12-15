/**
 * Prépare la base de test avant les tests d'intégration :
 * crée la base si besoin, la vide entièrement, puis applique toutes les migrations.
 *
 * Garde-fou : refuse toute base dont le nom ne se termine pas par "_test".
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { testEnv } from "./test-env.mjs";

export default async function setup() {
  const url = testEnv.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante pour les tests d'intégration");

  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^[a-z0-9_]+_test$/.test(dbName)) {
    throw new Error(`Refus : la base de test doit se terminer par "_test" (reçu : "${dbName}")`);
  }

  // 1. Créer la base si elle n'existe pas (connexion à la base d'administration "postgres").
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `Base de test injoignable (${parsed.host}). Lancez "pnpm db:up". Détail : ${(err as Error).message}`,
    );
  }
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }

  // 2. Repartir d'un schéma vide, puis appliquer les migrations versionnées.
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query("DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  } finally {
    await pool.end();
  }
}
