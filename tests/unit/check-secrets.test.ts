import { describe, expect, it } from "vitest";
import { findSecrets, forbiddenFile } from "../../scripts/check-secrets";

describe("contrôle de secrets", () => {
  it("repère les formats de clés sans jamais renvoyer leur valeur", () => {
    const key = `mp_live_${"a1B2c3D4e5F6g7H8"}`;
    const hits = findSecrets(`const k = "${key}";`);
    expect(hits).toEqual(["ligne 1 : clé Mepaye"]);
    expect(JSON.stringify(hits)).not.toContain(key);
    expect(findSecrets(`url = "postgres://admin:motdepasse-long@db.exemple.com/app"`)).toHaveLength(1);
    expect(findSecrets("-----BEGIN PRIVATE KEY-----")).toHaveLength(1);
  });

  it("ignore les valeurs factices et la base locale de développement", () => {
    expect(findSecrets('MEPAYE_API_KEY: "mp_test_factice_0000000000"')).toEqual([]);
    expect(findSecrets("postgres://virtualmail:virtualmail_dev@127.0.0.1:54329/virtualmail")).toEqual([]);
    expect(findSecrets("clé du type vmk_votre_cle")).toEqual([]);
  });

  it("refuse un fichier .env suivi, sauf le modèle", () => {
    expect(forbiddenFile(".env.local")).toBe(true);
    expect(forbiddenFile("worker/.env")).toBe(true);
    expect(forbiddenFile(".env.example")).toBe(false);
  });
});
