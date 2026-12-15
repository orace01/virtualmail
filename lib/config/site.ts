import "server-only";
import { getEnv } from "./env";

/** Identité publique du site. Le nom et le domaine restent configurables (marque non arrêtée). */
export function getSiteConfig() {
  const env = getEnv();
  return {
    name: env.APP_NAME,
    url: new URL(env.APP_URL),
  };
}
