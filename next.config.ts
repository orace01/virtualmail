import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * En-têtes de sécurité de base, appliqués à toutes les routes.
 * Ne pas passer Referrer-Policy à "no-referrer" : les navigateurs enverraient alors
 * `Origin: null` sur les formulaires, ce qui casserait le contrôle d'origine (CSRF).
 */
/**
 * CSP sans nonce : un nonce impose le rendu dynamique de toutes les pages et il est incompatible
 * avec le prérendu partiel (`cacheComponents`), voir le guide CSP de Next.js. `script-src` garde
 * donc 'unsafe-inline' ; la défense contre le XSS repose d'abord sur l'échappement de React,
 * l'assainissement du HTML des e-mails et son affichage dans un cadre `sandbox` sans script.
 */
export function contentSecurityPolicy(isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy(!isProd) },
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
