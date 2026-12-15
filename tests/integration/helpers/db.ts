import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/lib/db/schema";

export function createTestDb() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  const db = drizzle(pool, { schema });
  return { db, pool, close: () => pool.end() };
}

export const uniq = () => Math.random().toString(36).slice(2, 10);

/** Renvoie le nom de la contrainte PostgreSQL violée par la promesse, ou échoue. */
export async function violatedConstraint(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    const e = err as { constraint?: string; cause?: { constraint?: string } };
    const name = e.constraint ?? e.cause?.constraint;
    if (name) return name;
    throw err;
  }
  throw new Error("La requête aurait dû violer une contrainte");
}
