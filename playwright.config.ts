import { defineConfig } from "@playwright/test";

/**
 * Bout en bout sur le build de PRODUCTION (donc avec la vraie CSP), avec le Google Chrome installé
 * et un profil jetable. Prérequis : `pnpm db:up db:migrate db:seed` (base locale).
 */
const PORT = 3112;

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, channel: "chrome" },
  webServer: { command: `pnpm start -p ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: false },
});
