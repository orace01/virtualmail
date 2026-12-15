import type { MetadataRoute } from "next";
import { getSiteConfig } from "@/lib/config/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/compte", "/connexion", "/paiement/"] },
    sitemap: new URL("/sitemap.xml", getSiteConfig().url).toString(),
  };
}
