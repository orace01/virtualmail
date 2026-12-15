import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { requireEnv } from "@/lib/config/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

// Réutilise le pool entre les rechargements à chaud du serveur de développement.
const globalForDb = globalThis as unknown as { __virtualmailPool?: Pool; __virtualmailDb?: Database };

export function getDb(): Database {
  if (!globalForDb.__virtualmailDb) {
    const pool = new Pool({
      connectionString: requireEnv("DATABASE_URL"),
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
    });
    // Ne jamais journaliser la chaîne de connexion ni l'objet d'erreur complet.
    pool.on("error", (err) => console.error("[db] erreur du pool :", err.message));
    globalForDb.__virtualmailPool = pool;
    globalForDb.__virtualmailDb = drizzle(pool, { schema });
  }
  return globalForDb.__virtualmailDb;
}
