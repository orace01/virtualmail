"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";

export interface Offer {
  code: string;
  name: string;
  tier: "pass" | "pro";
  /** Prix formaté, ou null tant qu'il n'est pas fixé (offre non achetable). */
  price: string | null;
  features: string[];
}

interface Account {
  email: string;
}

function OfferCard({ offer, account }: { offer: Offer; account: Account | null | undefined }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [waiver, setWaiver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsLogin = offer.tier === "pro" && account === null;

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { paymentUrl } = await apiFetch<{ paymentUrl: string }>("/api/checkout", {
        method: "POST",
        json: { productCode: offer.code, waiver, ...(account ? {} : { email }) },
      });
      window.location.assign(paymentUrl);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? err.message : "Une erreur est survenue.");
    }
  }

  return (
    <article className={`card flex flex-col gap-3 p-6 ${offer.tier === "pro" ? "border-2 border-air" : ""}`}>
      {offer.tier === "pro" && <p className="w-fit rounded-full bg-air px-3 py-1 text-xs font-bold text-background">API incluse</p>}
      <h3 className="text-xl font-bold">{offer.name}</h3>
      <p className={offer.price ? "text-2xl font-semibold" : "text-sm text-muted"}>{offer.price ?? "Prix bientôt disponible"}</p>
      <ul className="checks flex flex-col gap-1.5 border-t border-border pt-3 text-sm text-muted">
        {offer.features.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      {offer.price && account !== undefined && (
        <div className="mt-auto">
          {needsLogin ? (
            <p className="text-sm">
              <Link href="/connexion" className="text-accent underline">
                Connectez-vous
              </Link>{" "}
              pour souscrire à cette offre.
            </p>
          ) : !open ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="w-full rounded-md bg-accent px-4 py-2 font-medium text-on-accent hover:brightness-110"
            >
              Choisir
            </button>
          ) : (
            <form onSubmit={pay} className="flex flex-col gap-2">
              {!account && (
                <>
                  <label htmlFor={`email-${offer.code}`} className="text-sm">
                    Votre adresse e-mail permanente (pour retrouver l&apos;achat)
                  </label>
                  <input
                    id={`email-${offer.code}`}
                    type="email"
                    required
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="field"
                  />
                </>
              )}
              <label className="flex gap-2 text-xs text-muted">
                <input type="checkbox" required checked={waiver} onChange={(e) => setWaiver(e.target.checked)} />
                <span>
                  Je demande l&apos;accès immédiat au service et je renonce expressément à mon droit de rétractation.
                  Aucun remboursement. J&apos;accepte les{" "}
                  <Link href="/conditions" className="underline">
                    conditions d&apos;utilisation et de vente
                  </Link>
                  .
                </span>
              </label>
              <button
                type="submit"
                disabled={busy || !waiver}
                className="btn btn-primary"
              >
                {busy ? "Redirection…" : `Payer ${offer.price}`}
              </button>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      )}
    </article>
  );
}

export function PaidOffers({ offers }: { offers: Offer[] }) {
  // undefined : en cours de chargement ; null : visiteur sans compte.
  const [account, setAccount] = useState<Account | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: Account | null }>("/api/inbox").then(
      (state) => active && setAccount(state.account),
      () => active && setAccount(null),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {offers.map((offer) => (
        <OfferCard key={offer.code} offer={offer} account={account} />
      ))}
    </div>
  );
}
