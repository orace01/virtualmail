import { describe, expect, it } from "vitest";
import { DEV_ONLY_EXTENSIONS, pageExtensionsFor } from "../../next.config";
import { POST } from "@/app/api/dev/simulate/route.dev";

describe("simulateur d'e-mail (développement uniquement)", () => {
  it("n'est pas reconnu comme route hors développement", () => {
    for (const env of ["production", "test", undefined]) {
      const exts = pageExtensionsFor(env);
      for (const devExt of DEV_ONLY_EXTENSIONS) expect(exts, String(env)).not.toContain(devExt);
    }
    expect(pageExtensionsFor("development")).toContain("dev.ts");
  });

  it("répond 404 si appelé directement hors développement", async () => {
    expect(process.env.NODE_ENV).not.toBe("development");
    const res = await POST(
      new Request("http://localhost:3000/api/dev/simulate", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ inboxId: "00000000-0000-4000-8000-000000000000" }),
      }),
    );
    expect(res.status).toBe(404);
  });
});
