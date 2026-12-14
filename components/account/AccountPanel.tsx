"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiFetch, formatDateTime } from "@/lib/client/api";

export interface AccountOverview {
  email: string;
  createdAt: string;
  plan: { tier: "free" | "pass" | "pro"; label: string; endsAt: string | null };
  entitlements: { tier: string; productName: string; startsAt: string; endsAt: string }[];
  purchases: {
    reference: string;
    productName: string;
    amountMinor: number;
    currency: string;
    status: string;
    createdAt: string;
    paidAt: string | null;
  }[];
}

const STATUS_LABELS: Record<string, string> = {
  created: "Créé",
  pending: "En attente",
  paid: "Payé",
  failed: "Échoué",
  cancelled: "Annulé",
  refunded: "Remboursé",
  expired: "Expiré",
};

export function formatAmount(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(amountMinor / 100);
}

type LoadState = { kind: "loading" } | { kind: "signed_out" } | { kind: "error"; message: string } | { kind: "ready"; data: AccountOverview };

export function AccountPanel() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<AccountOverview>("/api/account").then(
      (data) => active && setState({ kind: "ready", data }),
      (err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) setState({ kind: "signed_out" });
        else setState({ kind: "error", message: err instanceof ApiError ? err.message : "Une erreur est survenue." });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function logout() {
    setBusy(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
      setState({ kind: "signed_out" });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch("/api/account", { method: "DELETE", json: { confirm: confirmText } });
      setState({ kind: "signed_out" });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  const box = "rounded-xl border border-border bg-surface p-5";

  if (state.kind === "loading") return <p className={`${box} text-muted`}>Chargement…</p>;
  if (state.kind === "error") return <p role="alert" className={box}>{state.message}</p>;
  if (state.kind === "signed_out") {
    return (
      <div className={box}>
        <p>Vous n&apos;êtes pas connecté.</p>
        <p className="mt-2 text-sm">
          <Link href="/connexion" className="text-accent underline">
            Se connecter
          </Link>
        </p>
      </div>
    );
  }

  const { data } = state;
  return (
    <div className="flex flex-col gap-6">
      <section className={box} aria-labelledby="profil">
        <h2 id="profil" className="text-lg font-semibold">
          Profil
        </h2>
        <p className="mt-2 break-all">{data.email}</p>
        <p className="text-sm text-muted">Compte créé le {formatDateTime(data.createdAt)}</p>
        <p className="mt-3">
          Offre active : <strong>{data.plan.label}</strong>
          {data.plan.endsAt && <span className="text-sm text-muted"> jusqu&apos;au {formatDateTime(data.plan.endsAt)}</span>}
        </p>
        {data.entitlements.length > 1 && (
          <ul className="mt-2 text-sm text-muted">
            {data.entitlements.map((e) => (
              <li key={`${e.productName}-${e.startsAt}`}>
                {e.productName} : du {formatDateTime(e.startsAt)} au {formatDateTime(e.endsAt)}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm">
          <Link href="/tarifs" className="text-accent underline">
            Voir les offres
          </Link>
        </p>
      </section>

      <section className={box} aria-labelledby="achats">
        <h2 id="achats" className="text-lg font-semibold">
          Achats
        </h2>
        {data.purchases.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Aucun achat.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-4 font-normal">Date</th>
                  <th className="py-1 pr-4 font-normal">Offre</th>
                  <th className="py-1 pr-4 font-normal">Montant</th>
                  <th className="py-1 pr-4 font-normal">Statut</th>
                  <th className="py-1 font-normal">Référence</th>
                </tr>
              </thead>
              <tbody>
                {data.purchases.map((p) => (
                  <tr key={p.reference} className="border-t border-border">
                    <td className="py-1 pr-4">{formatDateTime(p.createdAt)}</td>
                    <td className="py-1 pr-4">{p.productName}</td>
                    <td className="py-1 pr-4">{formatAmount(p.amountMinor, p.currency)}</td>
                    <td className="py-1 pr-4">{STATUS_LABELS[p.status] ?? p.status}</td>
                    <td className="py-1 font-mono text-xs">{p.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={box} aria-labelledby="session">
        <h2 id="session" className="text-lg font-semibold">
          Session
        </h2>
        <button
          type="button"
          onClick={logout}
          disabled={busy}
          className="mt-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background disabled:opacity-50"
        >
          Se déconnecter
        </button>
      </section>

      <section className="rounded-xl border border-red-500/40 p-5" aria-labelledby="suppression">
        <h2 id="suppression" className="text-lg font-semibold">
          Supprimer mon compte
        </h2>
        <p className="mt-2 text-sm text-muted">
          Vos adresses, messages, clés API et offres en cours sont supprimés immédiatement et définitivement. Une offre
          en cours n&apos;est pas remboursée. Les enregistrements de paiement sont conservés sans votre adresse e-mail.
        </p>
        <label htmlFor="confirm-delete" className="mt-3 block text-sm">
          Tapez <strong>SUPPRIMER</strong> pour confirmer
        </label>
        <div className="mt-1 flex flex-col gap-2 sm:flex-row">
          <input
            id="confirm-delete"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            className="rounded-md border border-border bg-background px-3 py-1.5"
            autoComplete="off"
          />
          <button
            type="button"
            onClick={deleteAccount}
            disabled={busy || confirmText !== "SUPPRIMER"}
            className="rounded-md bg-red-500 px-3 py-1.5 font-medium text-black disabled:opacity-50"
          >
            Supprimer définitivement
          </button>
        </div>
      </section>

      {actionError && (
        <p role="alert" className="text-sm text-red-300">
          {actionError}
        </p>
      )}
    </div>
  );
}
