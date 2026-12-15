/** Exploitation : `pnpm admin <commande>`. Agit sur la base désignée par DATABASE_URL. */
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import * as admin from "../lib/domain/admin";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: console.error });

const USAGE = `Usage : pnpm admin <commande>
  reports                          signalements ouverts
  close-report <id> actioned|dismissed
  suspend-inbox <adresse>          | restore-inbox <adresse>
  suspend-user <email>             | restore-user <email>
  domains                          liste des domaines
  add-domain <nom> [--private]
  disable-domain <nom>             | enable-domain <nom>`;

/** Les champs saisis par le public ne doivent pas piloter le terminal. */
const clean = (value: string | null) => (value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ");

async function main() {
  const [command, arg, extra] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Variable d'environnement manquante : DATABASE_URL");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  const done = (ok: boolean) => {
    if (!ok) throw new Error("Introuvable.");
    console.log("Fait.");
  };
  const need = (value: string | undefined): string => {
    if (!value) throw new Error(USAGE);
    return value;
  };

  try {
    switch (command) {
      case "reports":
        for (const r of await admin.listOpenReports(db)) {
          console.log(`${r.id}  ${r.createdAt.toISOString()}  ${r.category}  ${clean(r.address)}\n    ${clean(r.details)}`);
        }
        break;
      case "close-report":
        if (extra !== "actioned" && extra !== "dismissed") throw new Error(USAGE);
        done(await admin.closeReport(db, need(arg), extra));
        break;
      case "suspend-inbox":
      case "restore-inbox":
        done(await admin.setInboxSuspended(db, need(arg), command === "suspend-inbox"));
        break;
      case "suspend-user":
      case "restore-user":
        done(await admin.setUserSuspended(db, need(arg), command === "suspend-user"));
        break;
      case "domains":
        for (const d of await admin.listDomainRows(db)) {
          console.log(`${d.name}  ${d.isPrivate ? "privé" : "public"}  ${d.isActive ? "actif" : "désactivé"}`);
        }
        break;
      case "add-domain":
        console.log(`Domaine prêt : ${await admin.addDomain(db, need(arg), extra === "--private")}`);
        break;
      case "disable-domain":
      case "enable-domain":
        done(await admin.setDomainActive(db, need(arg), command === "enable-domain"));
        break;
      default:
        console.log(USAGE);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "Erreur inconnue");
  process.exit(1);
});
