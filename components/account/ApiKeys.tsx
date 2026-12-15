"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { ApiError, apiFetch, formatDateTime } from "@/lib/client/api";

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur est survenue.");

export function ApiKeys({ canCreate }: { canCreate: boolean }) {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ keys: ApiKey[] }>("/api/account/keys").then(
      (data) => active && setKeys(data.keys),
      (err) => active && setError(message(err)),
    );
    return () => {
      active = false;
    };
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<ApiKey & { key: string }>("/api/account/keys", { method: "POST", json: { name } });
      setCreated({ name: result.name, key: result.key });
      setKeys((current) => [{ ...result, lastUsedAt: null }, ...(current ?? [])]);
      setName("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(key: ApiKey) {
    if (!window.confirm(`Révoquer la clé « ${key.name} » ? Les programmes qui l'utilisent cesseront de fonctionner.`)) return;
    setError(null);
    try {
      await apiFetch(`/api/account/keys/${key.id}`, { method: "DELETE" });
      setKeys((current) => (current ?? []).filter((k) => k.id !== key.id));
      setCreated(null);
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5" aria-labelledby="cles">
      <h2 id="cles" className="text-lg font-semibold">
        Clés API
      </h2>
      <p className="mt-1 text-sm text-muted">
        Voir la{" "}
        <Link href="/api-docs" className="text-accent underline">
          documentation de l&apos;API
        </Link>
        . Une clé donne accès à vos adresses : gardez-la sur votre serveur.
      </p>

      {created && (
        <div role="status" className="mt-3 rounded-lg border border-amber-500/50 p-3">
          <p className="text-sm">
            Clé « {created.name} » créée. Copiez-la maintenant : elle ne sera plus jamais affichée.
          </p>
          <p className="mt-2 break-all font-mono text-sm">{created.key}</p>
          <div className="mt-2 flex gap-2">
            <CopyButton value={created.key} label="Copier la clé" />
            <button type="button" onClick={() => setCreated(null)} className="rounded-md border border-border px-3 py-2 text-sm">
              J&apos;ai copié la clé
            </button>
          </div>
        </div>
      )}

      {keys === null ? (
        <p className="mt-3 text-sm text-muted">Chargement…</p>
      ) : keys.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Aucune clé active.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm">
              <span>
                <strong>{k.name}</strong> <span className="font-mono text-muted">{k.prefix}…</span>
                <span className="block text-xs text-muted">
                  Créée le {formatDateTime(k.createdAt)} ·{" "}
                  {k.lastUsedAt ? `utilisée le ${formatDateTime(k.lastUsedAt)}` : "jamais utilisée"}
                </span>
              </span>
              <button type="button" onClick={() => revoke(k)} className="rounded-md border border-red-500/50 px-3 py-1">
                Révoquer
              </button>
            </li>
          ))}
        </ul>
      )}

      {canCreate ? (
        <form onSubmit={create} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1 text-sm">
            Nom de la nouvelle clé
            <input
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-md border border-border bg-background px-2 py-1.5"
            />
          </label>
          <button type="submit" disabled={busy} className="rounded-md bg-accent px-3 py-1.5 font-medium text-black disabled:opacity-50">
            Créer une clé
          </button>
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted">
          La création de clés nécessite l&apos;offre Pro.{" "}
          <Link href="/tarifs" className="text-accent underline">
            Voir les tarifs
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-300">
          {error}
        </p>
      )}
    </section>
  );
}
