import "server-only";
import { getEnv } from "./env";

export function getContactEmail(): string | null {
  return getEnv().CONTACT_EMAIL ?? null;
}
