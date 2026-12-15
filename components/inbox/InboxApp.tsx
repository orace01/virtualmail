"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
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

  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [query, setQuery] = useState("");

  // Première visite : une adresse est prête sans clic. Une seule tentative par chargement de page ;
  // les quotas du serveur s'appliquent, et le bouton reste disponible en cas de refus.
  const autoCreated = useRef(false);
  useEffect(() => {
    if (!state || autoCreated.current) return;
    autoCreated.current = true;
    if (state.inboxes.length > 0) return;
    apiFetch("/api/inbox", { method: "POST", json: {} })
      .then(load)
      .catch((err: unknown) => setNotice(err instanceof ApiError ? err.message : "La création a échoué."));
  }, [state, load]);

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
    if (notice) {
      return (
        <div role="alert" className="card flex flex-col items-center gap-4 p-8 text-center">
          <p>{notice}</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Réessayer
          </button>
        </div>
      );
    }
    return (
      <div className="card p-6 text-muted" aria-busy="true">
        Chargement de votre boîte…
      </div>
    );
  }

  const canCustomize = state.plan.limits.customLocalPart || state.domains.some((d) => d.isPrivate && d.allowed);
  const lifetime = inbox ? new Date(inbox.expiresAt).getTime() - new Date(inbox.createdAt).getTime() : 0;
  const unread = messages.filter((m) => !m.read).length;
  const needle = query.trim().toLowerCase();
  const visible = messages.filter(
    (m) =>
      (filter === "all" || !m.read) &&
      (!needle || `${m.from.name ?? ""} ${m.from.address ?? ""} ${m.subject ?? ""} ${m.preview}`.toLowerCase().includes(needle)),
  );

  return (
    <div className="flex flex-col gap-4">
      {state.inboxes.length > 1 && (
        <nav aria-label="Vos adresses" className="flex flex-wrap justify-center gap-2">
          {state.inboxes.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-current={i.id === selectedInboxId}
              onClick={() => {
                setSelectedInboxId(i.id);
                setSelectedMessage(null);
              }}
              className={`max-w-full cursor-pointer truncate rounded-full px-3 py-1.5 font-mono text-xs ${
                i.id === selectedInboxId ? "bg-foreground text-background" : "border border-border bg-surface"
              }`}
            >
              {i.address}
            </button>
          ))}
        </nav>
      )}

      <div className="card overflow-hidden">
        <div className="airmail" aria-hidden="true" />

        {/* Adresse, copie et compte à rebours */}
        <section aria-label="Votre adresse">
          {inbox ? (
            <div className="flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="mb-2 flex items-center gap-2 text-sm font-medium text-muted">
                  <Icon name="mail" className="h-4 w-4 text-air" />
                  Votre adresse temporaire
                </p>
                <output className="block break-all font-mono text-xl font-semibold sm:text-3xl" aria-label="Adresse e-mail">
                  {inbox.address}
                </output>
              </div>
              <CopyButton value={inbox.address} label="Copier l'adresse" copiedLabel="Adresse copiée" className="px-7 py-3.5 text-base" />
              <div className="flex items-center justify-center gap-3 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <Icon name="clock" className="h-5 w-5 text-muted" />
                <div aria-live="off">
                  <p className="text-xs text-muted">{expired ? "Adresse" : "Expire dans"}</p>
                  <p className={`font-mono text-2xl font-semibold tabular-nums ${expired ? "text-danger" : ""}`}>
                    {expired ? "expirée" : remaining === null ? "--:--" : formatRemaining(remaining)}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 p-8 text-center">
              <p className="text-muted">Générez une adresse en un clic. Aucune inscription n&apos;est nécessaire.</p>
              <button type="button" onClick={createInbox} disabled={busy} className="btn btn-primary px-8 py-4 text-base">
                {busy ? "Création…" : "Générer mon adresse"}
              </button>
            </div>
          )}
          <div aria-hidden="true" className="h-[3px] bg-border">
            <div
              className="h-full bg-air transition-[width] duration-1000 ease-linear"
              style={{ width: remaining && remaining > 0 && lifetime ? `${Math.min(100, (remaining / lifetime) * 100)}%` : "0%" }}
            />
          </div>
        </section>

        {/* État et actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-5 py-3">
          <p className="flex items-center gap-2 text-sm text-muted">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${pollError || expired ? "bg-danger" : "animate-pulse bg-air"}`} />
            <span aria-live="polite">
              {notice ?? pollError ?? (expired ? "Les messages de cette adresse ont été supprimés." : "En attente de nouveaux messages")}
            </span>
          </p>
          {inbox && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={createInbox} disabled={busy} className="btn btn-ghost px-4 py-1.5">
                <Icon name="refresh" className="h-4 w-4" />
                Nouvelle adresse
              </button>
              <button type="button" onClick={deleteInbox} disabled={busy} className="btn btn-ghost px-4 py-1.5">
                <Icon name="trash" className="h-4 w-4" />
                Supprimer maintenant
              </button>
            </div>
          )}
        </div>

        {canCustomize && (
          <details className="border-b border-border px-5 py-3 text-sm">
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
                    className="field font-mono"
                    placeholder="mon-alias"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span>Domaine</span>
                <select value={domain} onChange={(e) => setDomain(e.target.value)} className="field">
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
              <button type="button" onClick={createInbox} disabled={busy} className="btn btn-primary">
                Créer
              </button>
            </div>
          </details>
        )}

        {/* Boîte de réception : liste à gauche, lecture à droite */}
        <section aria-label="Messages reçus" className="grid grid-cols-1 lg:min-h-[34rem] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className={`min-w-0 flex-col border-border lg:flex lg:border-r ${selectedMessage ? "hidden" : "flex"}`}>
            <div className="flex flex-col gap-3 border-b border-border p-4">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Icon name="inbox" className="h-5 w-5 text-air" />
                Boîte de réception
                <span className="rounded-full bg-background px-2 py-0.5 font-sans text-xs font-semibold text-muted">{messages.length}</span>
              </h2>
              <div role="group" aria-label="Filtrer les messages" className="flex w-fit gap-1 rounded-full border border-border bg-background p-1">
                {(
                  [
                    ["all", "Tous les messages"],
                    ["unread", "Non lus"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                      filter === value ? "bg-surface text-foreground shadow-card" : "text-muted"
                    }`}
                  >
                    {label}
                    {value === "unread" && unread > 0 && (
                      <span className="ml-1.5 rounded-full bg-accent px-1.5 text-on-accent">{unread}</span>
                    )}
                  </button>
                ))}
              </div>
              <label className="field flex items-center gap-2">
                <Icon name="search" className="h-4 w-4 text-muted" />
                <span className="sr-only">Chercher dans les messages</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Chercher"
                  className="w-full bg-transparent text-sm outline-none"
                />
              </label>
            </div>
            {visible.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted">
                {messages.length === 0 ? "Aucun message pour le moment. Ils s'afficheront ici automatiquement." : "Aucun message ne correspond."}
              </p>
            ) : (
              <ul className="max-h-[30rem] overflow-y-auto" aria-live="polite">
                {visible.map((m) => {
                  const sender = m.from.name || m.from.address || "Expéditeur inconnu";
                  return (
                    <li key={m.id} className="border-b border-border">
                      <button
                        type="button"
                        onClick={() => openMessage(m.id)}
                        aria-current={selectedMessage?.id === m.id}
                        className={`flex w-full cursor-pointer gap-3 border-l-4 p-4 text-left transition hover:bg-background ${
                          selectedMessage?.id === m.id ? "border-l-accent bg-background" : "border-l-transparent"
                        }`}
                      >
                        <span aria-hidden="true" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-air font-display font-bold text-background">
                          {sender.charAt(0).toUpperCase()}
                          {!m.read && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-accent" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex justify-between gap-2">
                            <span className="truncate text-sm font-bold">{sender}</span>
                            <time dateTime={m.receivedAt} className="shrink-0 text-xs text-muted">
                              {formatTime(m.receivedAt)}
                            </time>
                          </span>
                          <span className={`block truncate text-sm ${m.read ? "" : "font-semibold"}`}>
                            {!m.read && <span className="sr-only">Non lu : </span>}
                            {m.subject || "(sans objet)"}
                          </span>
                          <span className="block truncate text-xs text-muted">{m.preview}</span>
                          {m.codes[0] && (
                            <span className="mt-1.5 inline-block rounded-md bg-accent/10 px-2 py-0.5 text-xs text-accent">
                              Code détecté : <span className="font-mono font-semibold">{m.codes[0]}</span>
                            </span>
                          )}
                          {m.senderWarning === "failed" && <span className="block text-xs text-danger">⚠ Expéditeur non authentifié</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className={`min-w-0 lg:block ${selectedMessage ? "block" : "hidden"}`}>
            {selectedMessage ? (
              <div className="p-5">
                <MessageDetail message={selectedMessage} onClose={() => setSelectedMessage(null)} />
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <span className="flex h-20 w-20 -rotate-6 items-center justify-center rounded-2xl border-2 border-dashed border-border text-muted">
                  <Icon name="mail" className="h-9 w-9" />
                </span>
                <p className="font-display text-xl font-bold">Aucun message sélectionné</p>
                <p className="max-w-xs text-sm text-muted">Sélectionnez un message dans la liste pour afficher son contenu.</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {IS_DEV && inbox && !expired && (
        <section aria-label="Outils de développement" className="rounded-2xl border border-dashed border-warn/50 p-3 text-sm">
          <p className="mb-2 text-warn">Développement uniquement : simuler un e-mail entrant</p>
          <div className="flex flex-wrap gap-2">
            {(["code", "html", "phishing"] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => simulate(preset)}
                className="cursor-pointer rounded-full border border-warn/50 px-3 py-1"
              >
                {preset === "code" ? "Code de vérification" : preset === "html" ? "E-mail HTML" : "Tentative d'hameçonnage"}
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="text-center text-sm text-muted">
        <strong className="text-foreground">Offre {state.plan.label}</strong> — {describeLimits(state)}
        {state.plan.endsAt && <> · jusqu&apos;au {new Date(state.plan.endsAt).toLocaleString("fr-FR")}</>}
        {state.plan.tier === "free" && (
          <>
            {" · "}
            <Link href="/tarifs" className="text-accent underline">
              Voir les offres
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
