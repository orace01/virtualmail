"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { ApiError, apiFetch, formatRemaining, formatTime } from "@/lib/client/api";
import { MessageDetail } from "./MessageDetail";
import type { InboxView, MessageDetail as Detail, MessageSummary, StateResponse } from "./types";

const POLL_VISIBLE_MS = 5_000;
const POLL_HIDDEN_MS = 20_000;
const IS_DEV = process.env.NODE_ENV === "development";

// Horloge partagée, uniquement dans le navigateur (0 pendant le pré-rendu serveur).
let clockNow = 0;
let clockTimer: number | undefined;
const clockListeners = new Set<() => void>();

function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (clockTimer === undefined) {
    clockNow = Date.now();
    clockTimer = window.setInterval(() => {
      clockNow = Date.now();
      clockListeners.forEach((l) => l());
    }, 1000);
    queueMicrotask(() => clockListeners.forEach((l) => l()));
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0) {
      window.clearInterval(clockTimer);
      clockTimer = undefined;
    }
  };
}

/** Heure courante (ms) corrigée du décalage avec le serveur ; 0 tant qu'elle n'est pas connue. */
function useClock(offsetMs: number) {
  const now = useSyncExternalStore(subscribeClock, () => clockNow, () => 0);
  return now === 0 ? 0 : now + offsetMs;
}

function describeLimits(state: StateResponse): string {
  const l = state.plan.limits;
  const ttl = l.inboxTtlSeconds >= 86400 ? `${Math.round(l.inboxTtlSeconds / 86400)} j` : `${Math.round(l.inboxTtlSeconds / 60)} min`;
  return `adresses valables ${ttl} · ${l.maxMessagesPerInbox} messages max par adresse · ${l.maxActiveInboxes} adresses actives`;
}

/** Interrogation périodique des messages d'une boîte, avec ETag et ralentissement en arrière-plan. */
function useMessages(inbox: InboxView | null, expired: boolean, onGone: () => void) {
  // Messages indexés par boîte : changer de boîte n'affiche jamais les messages d'une autre.
  const [store, setStore] = useState<{ inboxId: string | null; messages: MessageSummary[] }>({ inboxId: null, messages: [] });
  const [error, setError] = useState<string | null>(null);
  const etagRef = useRef<string | null>(null);
  const inboxId = inbox?.id ?? null;
  const messages = store.inboxId === inboxId ? store.messages : [];
  const setMessages = useCallback(
    (update: (list: MessageSummary[]) => MessageSummary[]) =>
      setStore((current) => (current.inboxId === inboxId ? { inboxId, messages: update(current.messages) } : current)),
    [inboxId],
  );

  useEffect(() => {
    etagRef.current = null;
    if (!inboxId || expired) return;

    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const headers: Record<string, string> = {};
        if (etagRef.current) headers["if-none-match"] = etagRef.current;
        const res = await fetch(`/api/inbox/${inboxId}/messages`, { headers, credentials: "same-origin", cache: "no-store" });
        if (cancelled) return;
        if (res.status === 404) {
          onGone();
          return;
        }
        if (res.status === 200) {
          etagRef.current = res.headers.get("etag");
          const data = (await res.json()) as { messages: MessageSummary[] };
          if (!cancelled) setStore({ inboxId, messages: data.messages });
          setError(null);
        } else if (res.status !== 304) {
          setError("Connexion au serveur interrompue, nouvelle tentative…");
        }
      } catch {
        if (!cancelled) setError("Connexion au serveur interrompue, nouvelle tentative…");
      }
      if (!cancelled) {
        timer = window.setTimeout(poll, document.visibilityState === "visible" ? POLL_VISIBLE_MS : POLL_HIDDEN_MS);
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void poll();
      }
    };

    void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [inboxId, expired, onGone]);

  return { messages, error, setMessages };
}

export function InboxApp() {
  const [state, setState] = useState<StateResponse | null>(null);
  const [offset, setOffset] = useState(0);
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [domain, setDomain] = useState("");
  const [localPart, setLocalPart] = useState("");
  const now = useClock(offset);

  const applyState = useCallback((data: StateResponse) => {
    setOffset(new Date(data.serverNow).getTime() - Date.now());
    setState(data);
    setSelectedInboxId((current) =>
      current && data.inboxes.some((i) => i.id === current) ? current : (data.inboxes.at(-1)?.id ?? null),
    );
  }, []);

  const load = useCallback(async () => {
    try {
      applyState(await apiFetch<StateResponse>("/api/inbox"));
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Impossible de charger votre boîte.");
    }
  }, [applyState]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<StateResponse>("/api/inbox")
      .then((data) => {
        if (!cancelled) applyState(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setNotice(err instanceof ApiError ? err.message : "Impossible de charger votre boîte.");
      });
    return () => {
      cancelled = true;
    };
  }, [applyState]);

  const inbox = state?.inboxes.find((i) => i.id === selectedInboxId) ?? null;
  const remaining = inbox && now > 0 ? new Date(inbox.expiresAt).getTime() - now : null;
  const expired = remaining !== null && remaining <= 0;

  const onGone = useCallback(() => {
    setSelectedMessage(null);
    void load();
  }, [load]);
  const { messages, error: pollError, setMessages } = useMessages(inbox, expired, onGone);

  async function createInbox() {
    setBusy(true);
    setNotice(null);
    try {
      const body: Record<string, string> = {};
      if (domain) body.domain = domain;
      if (localPart.trim()) body.localPart = localPart.trim();
      const { inbox: created } = await apiFetch<{ inbox: InboxView }>("/api/inbox", { method: "POST", json: body });
      setLocalPart("");
      setSelectedMessage(null);
      await load();
      setSelectedInboxId(created.id);
      setNotice(`Nouvelle adresse créée : ${created.address}`);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "La création a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteInbox() {
    if (!inbox || !window.confirm(`Supprimer définitivement ${inbox.address} et ses messages ?`)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/inbox/${inbox.id}`, { method: "DELETE" });
      setSelectedMessage(null);
      setNotice("Adresse supprimée.");
      await load();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "La suppression a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function openMessage(id: string) {
    if (!inbox) return;
    try {
      const { message } = await apiFetch<{ message: Detail }>(`/api/inbox/${inbox.id}/messages/${id}`);
      setSelectedMessage(message);
      setMessages((list) => list.map((m) => (m.id === id ? { ...m, read: true } : m)));
      window.setTimeout(() => document.getElementById("message-subject")?.focus(), 0);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Impossible d'ouvrir ce message.");
    }
  }

  async function simulate(preset: "code" | "html" | "phishing") {
    if (!inbox) return;
    try {
      await apiFetch("/api/dev/simulate", { method: "POST", json: { inboxId: inbox.id, preset } });
      setNotice("E-mail simulé envoyé (développement).");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Simulation impossible.");
    }
  }

  if (!state) {
    return (
      <div className="rounded-xl border border-border bg-surface p-6 text-muted" aria-busy="true">
        Chargement de votre boîte…
      </div>
    );
  }

  const canCustomize = state.plan.limits.customLocalPart || state.domains.some((d) => d.isPrivate && d.allowed);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm">
        <p>
          <strong>Offre {state.plan.label}</strong>
          <span className="text-muted"> — {describeLimits(state)}</span>
          {state.plan.endsAt && <span className="text-muted"> · jusqu&apos;au {new Date(state.plan.endsAt).toLocaleString("fr-FR")}</span>}
        </p>
        {state.plan.tier === "free" && (
          <Link href="/tarifs" className="text-accent underline">
            Voir les offres
          </Link>
        )}
      </div>

      <p aria-live="polite" className="min-h-5 text-sm text-muted">
        {notice}
      </p>

      {state.inboxes.length > 1 && (
        <nav aria-label="Vos adresses" className="flex flex-wrap gap-2">
          {state.inboxes.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-current={i.id === selectedInboxId}
              onClick={() => {
                setSelectedInboxId(i.id);
                setSelectedMessage(null);
              }}
              className={`max-w-full truncate rounded-md px-3 py-1.5 font-mono text-xs ${
                i.id === selectedInboxId ? "bg-accent text-black" : "border border-border"
              }`}
            >
              {i.address}
            </button>
          ))}
        </nav>
      )}

      <section aria-label="Votre adresse" className="rounded-xl border border-border bg-surface p-5">
        {inbox ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">Votre adresse temporaire</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <output className="break-all font-mono text-lg sm:text-2xl" aria-label="Adresse e-mail">
                {inbox.address}
              </output>
              <CopyButton value={inbox.address} label="Copier l'adresse" copiedLabel="Adresse copiée" />
            </div>
            <p className={`text-sm ${expired ? "text-red-300" : "text-muted"}`} aria-live="off">
              {expired
                ? "Cette adresse a expiré : ses messages ont été supprimés."
                : remaining === null
                  ? "Calcul de l'expiration…"
                  : `Expire dans ${formatRemaining(remaining)}`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={createInbox}
                disabled={busy}
                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background disabled:opacity-50"
              >
                Nouvelle adresse
              </button>
              <button
                type="button"
                onClick={deleteInbox}
                disabled={busy}
                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background disabled:opacity-50"
              >
                Supprimer maintenant
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted">Générez une adresse en un clic. Aucune inscription n&apos;est nécessaire.</p>
            <button
              type="button"
              onClick={createInbox}
              disabled={busy}
              className="rounded-md bg-accent px-4 py-2 font-medium text-black hover:brightness-110 disabled:opacity-50"
            >
              {busy ? "Création…" : "Générer mon adresse"}
            </button>
          </div>
        )}

        {canCustomize && (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-muted">Choisir le nom ou le domaine</summary>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
              {state.plan.limits.customLocalPart && (
                <label className="flex flex-col gap-1">
                  <span>Nom (facultatif)</span>
                  <input
                    value={localPart}
                    onChange={(e) => setLocalPart(e.target.value)}
                    maxLength={40}
                    pattern="[a-z0-9._\-]{3,40}"
                    className="rounded-md border border-border bg-background px-2 py-1.5 font-mono"
                    placeholder="mon-alias"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span>Domaine</span>
                <select
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  className="rounded-md border border-border bg-background px-2 py-1.5"
                >
                  <option value="">Au hasard</option>
                  {state.domains
                    .filter((d) => d.allowed)
                    .map((d) => (
                      <option key={d.name} value={d.name}>
                        @{d.name}
                        {d.isPrivate ? " (réservé)" : ""}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                onClick={createInbox}
                disabled={busy}
                className="rounded-md bg-accent px-3 py-1.5 font-medium text-black disabled:opacity-50"
              >
                Créer
              </button>
            </div>
          </details>
        )}
      </section>

      {inbox && !expired && (
        <section aria-label="Messages reçus" className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className={`flex flex-col gap-2 ${selectedMessage ? "hidden lg:flex" : ""}`}>
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Messages ({messages.length})</h2>
              <span className="text-xs text-muted" aria-live="polite">
                {pollError ?? "Actualisation automatique"}
              </span>
            </div>
            {messages.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
                En attente de messages… Ils s&apos;afficheront ici automatiquement.
              </p>
            ) : (
              <ul className="flex flex-col gap-2" aria-live="polite">
                {messages.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => openMessage(m.id)}
                      aria-current={selectedMessage?.id === m.id}
                      className={`w-full rounded-lg border p-3 text-left transition hover:border-accent ${
                        selectedMessage?.id === m.id ? "border-accent" : "border-border"
                      } ${m.read ? "" : "bg-surface"}`}
                    >
                      <div className="flex justify-between gap-2 text-xs text-muted">
                        <span className="truncate">{m.from.name || m.from.address || "Expéditeur inconnu"}</span>
                        <time dateTime={m.receivedAt}>{formatTime(m.receivedAt)}</time>
                      </div>
                      <p className={`truncate ${m.read ? "" : "font-semibold"}`}>
                        {!m.read && <span className="sr-only">Non lu : </span>}
                        {m.subject || "(sans objet)"}
                      </p>
                      <p className="truncate text-sm text-muted">{m.preview}</p>
                      {m.codes[0] && (
                        <p className="mt-1 text-xs">
                          Code détecté : <span className="font-mono">{m.codes[0]}</span>
                        </p>
                      )}
                      {m.senderWarning === "failed" && <p className="mt-1 text-xs text-red-300">⚠ Expéditeur non authentifié</p>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={selectedMessage ? "" : "hidden lg:block"}>
            {selectedMessage ? (
              <MessageDetail message={selectedMessage} onClose={() => setSelectedMessage(null)} />
            ) : (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
                Sélectionnez un message pour l&apos;afficher.
              </p>
            )}
          </div>
        </section>
      )}

      {IS_DEV && inbox && !expired && (
        <section aria-label="Outils de développement" className="rounded-lg border border-dashed border-amber-500/50 p-3 text-sm">
          <p className="mb-2 text-amber-200">Développement uniquement : simuler un e-mail entrant</p>
          <div className="flex flex-wrap gap-2">
            {(["code", "html", "phishing"] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => simulate(preset)}
                className="rounded-md border border-amber-500/50 px-3 py-1"
              >
                {preset === "code" ? "Code de vérification" : preset === "html" ? "E-mail HTML" : "Tentative d'hameçonnage"}
              </button>
            ))}
          </div>
        </section>
      )}

      <aside className="rounded-lg border border-border p-4 text-sm text-muted">
        <h2 className="mb-1 font-medium text-foreground">Bon à savoir</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Les messages sont supprimés définitivement à l&apos;expiration de l&apos;adresse.</li>
          <li>
            N&apos;utilisez pas une adresse temporaire pour un compte important : vous ne pourrez plus recevoir ses e-mails de
            récupération.
          </li>
          <li>L&apos;envoi de messages depuis ces adresses est impossible. Les images distantes ne sont jamais chargées.</li>
        </ul>
      </aside>
    </div>
  );
}
