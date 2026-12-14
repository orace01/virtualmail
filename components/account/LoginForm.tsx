"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setState("sending");
    try {
      await apiFetch("/api/auth/login", { method: "POST", json: { email } });
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(err instanceof ApiError ? err.message : "Une erreur est survenue.");
    }
  }

  if (state === "sent") {
    return (
      <div role="status" className="rounded-xl border border-border bg-surface p-5">
        <p className="font-medium">Vérifiez votre boîte de réception.</p>
        <p className="mt-1 text-sm text-muted">
          Si l&apos;adresse est valide, un lien de connexion vient d&apos;être envoyé. Il expire dans 15 minutes et ne
          fonctionne qu&apos;une fois. Pensez à vérifier les indésirables.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <label htmlFor="email" className="text-sm font-medium">
        Adresse e-mail permanente
      </label>
      <input
        id="email"
        type="email"
        required
        autoComplete="email"
        maxLength={254}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="rounded-md border border-border bg-background px-3 py-2"
      />
      <button
        type="submit"
        disabled={state === "sending"}
        className="rounded-md bg-accent px-4 py-2 font-medium text-black hover:brightness-110 disabled:opacity-50"
      >
        {state === "sending" ? "Envoi…" : "Recevoir un lien de connexion"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <p className="text-xs text-muted">
        Pas de mot de passe. Les adresses temporaires et les achats de ce navigateur seront rattachés au compte si vous
        ouvrez le lien dans ce même navigateur.
      </p>
    </form>
  );
}
