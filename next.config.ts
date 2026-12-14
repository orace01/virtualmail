import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * En-têtes de sécurité de base, appliqués à toutes les routes.
 * La Content-Security-Policy (avec nonce) sera ajoutée à l'étape de durcissement.
 * Ne pas passer Referrer-Policy à "no-referrer" : les navigateurs enverraient alors
 * `Origin: null` sur les formulaires, ce qui casserait le contrôle d'origine (CSRF).
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

/**
 * Les fichiers `*.dev.ts` (simulateur d'e-mail) ne sont des routes qu'avec `next dev`.
 * En build de production, ils ne sont pas reconnus : la route n'existe pas.
 */
export const DEV_ONLY_EXTENSIONS = ["dev.ts"];
const DEFAULT_EXTENSIONS = ["tsx", "ts", "jsx", "js"];

export function pageExtensionsFor(nodeEnv: string | undefined): string[] {
  return nodeEnv === "development" ? [...DEV_ONLY_EXTENSIONS, ...DEFAULT_EXTENSIONS] : DEFAULT_EXTENSIONS;
}

const nextConfig: NextConfig = {
  pageExtensions: pageExtensionsFor(process.env.NODE_ENV),
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
