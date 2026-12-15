"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";

const CATEGORIES = [
  ["spam", "Spam"],
  ["phishing", "Hameçonnage (phishing)"],
  ["fraud", "Fraude ou usurpation"],
  ["illegal", "Contenu illicite"],
  ["other", "Autre"],
] as const;

const field = "rounded-md border border-border bg-background px-3 py-2";

export function AbuseForm() {
  const [form, setForm] = useState({ address: "", category: "spam", details: "", email: "" });
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const update = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      await apiFetch("/api/abuse", { method: "POST", json: form });
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(err instanceof ApiError ? err.message : "Une erreur est survenue.");
    }
  }

  if (state === "sent") {
    return (
      <p role="status" className="rounded-xl border border-border bg-surface p-5">
        Signalement reçu. Merci.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <label className="flex flex-col gap-1 text-sm">
        Adresse ou domaine concerné
        <input required minLength={3} maxLength={254} value={form.address} onChange={update("address")} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Motif
        <select value={form.category} onChange={update("category")} className={field}>
          {CATEGORIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Détails (facultatif, sans mot de passe ni code)
        <textarea rows={5} maxLength={2000} value={form.details} onChange={update("details")} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Votre e-mail pour une réponse (facultatif)
        <input type="email" maxLength={254} autoComplete="email" value={form.email} onChange={update("email")} className={field} />
      </label>
      <button
        type="submit"
        disabled={state === "sending"}
        className="self-start rounded-md bg-accent px-4 py-2 font-medium text-black disabled:opacity-50"
      >
        {state === "sending" ? "Envoi…" : "Envoyer le signalement"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}
