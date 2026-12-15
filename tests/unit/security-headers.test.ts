import { describe, expect, it } from "vitest";
import nextConfig, { contentSecurityPolicy } from "@/next.config";

describe("en-têtes de sécurité", () => {
  it("la CSP de production interdit eval, les objets, l'encadrement et toute origine externe", () => {
    const policy = contentSecurityPolicy(false);
    for (const directive of ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"]) {
      expect(policy).toContain(directive);
    }
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).not.toMatch(/https?:|\*/);
  });

  it("les en-têtes couvrent toutes les routes", async () => {
    const [rule] = await nextConfig.headers!();
    expect(rule.source).toBe("/:path*");
    expect(rule.headers.map((h) => h.key)).toEqual(
      expect.arrayContaining(["Content-Security-Policy", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"]),
    );
  });
});
