import type { MetadataRoute } from "next";
import { getSiteConfig } from "@/lib/config/site";

/** Pages publiques indexables. Les textes juridiques y entreront une fois validés. */
const PUBLIC_PATHS = [
  "/",
  "/tarifs",
  "/api-docs",
  "/faq",
  "/email-temporaire/proteger-sa-vie-privee",
  "/email-temporaire/tester-son-application",
  "/contact",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const { url } = getSiteConfig();
  return PUBLIC_PATHS.map((path) => ({ url: new URL(path, url).toString() }));
}
