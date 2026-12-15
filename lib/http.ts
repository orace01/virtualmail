import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { EnvError } from "@/lib/config/env";
import { errorSummary, logEvent } from "@/lib/log";
import { HttpError } from "@/lib/security/request";

const NO_STORE = { "Cache-Control": "no-store" };

/** Réponse JSON jamais mise en cache (données personnelles). */
export function json<T>(data: T, init: { status?: number; headers?: Record<string, string> } = {}) {
  return NextResponse.json(data, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function jsonError(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { ...NO_STORE, ...headers } });
}

/** Traduit une exception en réponse HTTP sans divulguer de détail interne. */
export function handleRouteError(err: unknown, route: string) {
  if (err instanceof HttpError) return jsonError(err.status, err.code, err.message, err.headers);
  if (err instanceof ZodError) {
    const fields = [...new Set(err.issues.map((i) => i.path.join(".") || "(racine)"))].slice(0, 10);
    return jsonError(422, "invalid_request", `Requête invalide : ${fields.join(", ")}.`);
  }
  if (err instanceof EnvError) {
    logEvent("error", "config_error", { route, detail: err.message });
    return jsonError(503, "not_configured", "Service temporairement indisponible.");
  }
  logEvent("error", "unhandled_error", { route, detail: errorSummary(err) });
  return jsonError(500, "internal_error", "Erreur interne.");
}
