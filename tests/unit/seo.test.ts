import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("référencement", () => {
  it("le plan du site ne liste que des pages existantes et publiques, en URL absolues", () => {
    const urls = sitemap().map((entry) => new URL(entry.url));
    expect(urls.length).toBeGreaterThan(5);
    for (const url of urls) {
      expect(url.origin).toBe("http://localhost:3000");
      expect(existsSync(`app${url.pathname === "/" ? "" : url.pathname}/page.tsx`)).toBe(true);
      expect(url.pathname).not.toMatch(/^\/(api\/|compte|connexion|paiement)/);
    }
  });

  it("robots.txt écarte les zones privées sans bloquer la documentation de l'API", () => {
    const rules = robots().rules as { disallow: string[] };
    expect(rules.disallow).toContain("/api/");
    expect(rules.disallow.some((prefix) => "/api-docs".startsWith(prefix))).toBe(false);
    expect(robots().sitemap).toBe("http://localhost:3000/sitemap.xml");
  });
});
