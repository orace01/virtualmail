import { loadEnvConfig } from "@next/env";
import { expect, test, type Page } from "@playwright/test";
import { buildSimulatedPayload } from "../lib/inbound/simulated";

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

/** Échoue sur toute violation de CSP ou erreur JavaScript. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" && /content security policy|hydrat|uncaught/i.test(text)) errors.push(text);
  });
  return errors;
}

test("parcours gratuit : créer, recevoir, lire, supprimer", async ({ page, request }) => {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  expect(secret, "INBOUND_WEBHOOK_SECRET absent : pnpm setup:env").toBeTruthy();
  const errors = watchErrors(page);

  await page.goto("/");
  await page.getByRole("button", { name: "Générer mon adresse" }).click();
  const address = (await page.getByLabel("Adresse e-mail").textContent())!.trim();
  expect(address).toMatch(/@.+\.test$/);
  await expect(page.getByText(/Expire dans/)).toBeVisible();

  for (const preset of ["code", "html"] as const) {
    const delivered = await request.post("/api/webhooks/inbound", {
      headers: { "x-webhook-secret": secret! },
      data: buildSimulatedPayload(address, preset),
    });
    expect(delivered.status()).toBe(200);
  }

  const list = page.getByRole("region", { name: "Messages reçus" });
  await expect(list.getByRole("heading", { name: "Messages (2)" })).toBeVisible({ timeout: 15_000 });
  await list.getByRole("button").filter({ hasText: "Code détecté" }).first().click();
  await expect(page.getByRole("region", { name: "Codes détectés" })).toBeVisible();

  // Le message HTML s'affiche dans un cadre isolé, sans script.
  await list.getByRole("listitem").first().getByRole("button").click();
  await page.getByRole("button", { name: /HTML|Mise en forme/i }).click();
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Supprimer maintenant" }).click();
  await expect(page.getByText("Adresse supprimée.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("les pages publiques s'affichent sans violation de la CSP ; le simulateur est absent", async ({ page, request }) => {
  const errors = watchErrors(page);
  for (const path of ["/tarifs", "/api-docs", "/faq", "/contact", "/connexion", "/compte", "/conditions"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await page.goto("/tarifs");
  await expect(page.getByRole("heading", { name: "Pass 24 h" })).toBeVisible();
  await page.goto("/compte");
  await expect(page.getByText("Vous n'êtes pas connecté.")).toBeVisible();
  expect((await request.post("/api/dev/simulate", { data: {} })).status()).toBe(404);
  expect(errors).toEqual([]);
});
