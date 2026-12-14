"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { formatAmount } from "@/lib/format";

interface Purchase {
  productName: string;
  status: string;
  amountMinor: number;
  currency: string;
  reference: string;
}

const MAX_ATTEMPTS = 60;

export function PaymentReturn() {
  const reference = useSearchParams().get("ref");
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reference) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;

    async function poll() {
      try {
        const result = await apiFetch<Purchase>(`/api/checkout/${encodeURIComponent(reference!)}`);
        if (!active) return;
        setPurchase(result);
        setError(null);
        if (result.status !== "pending" && result.status !== "created") return;
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          setError("Cet achat n'est pas visible depuis ce navigateur.");
          return;
        }
        setError("Vérification momentanément impossible. Nouvelle tentative…");
      }
      attempts++;
      if (attempts < MAX_ATTEMPTS) timer = setTimeout(poll, attempts < 20 ? 4000 : 10000);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [reference]);

  const box = "rounded-xl border border-border bg-surface p-5";

  if (!reference) return <p className={box}>Référence d&apos;achat absente.</p>;
  if (!purchase) {
    return (
      <div className={box} role="status">
        <p>{error ?? "Vérification du paiement…"}</p>
        {error && (
          <p className="mt-2 text-sm text-muted">
            Si vous avez payé, utilisez le lien reçu par e-mail pour retrouver votre achat, ou{" "}
            <Link href="/contact" className="underline">
              contactez-nous
            </Link>{" "}
            avec la référence <span className="font-mono break-all">{reference}</span>.
          </p>
        )}
      </div>
    );
  }

  const summary = `${purchase.productName} : ${formatAmount(purchase.amountMinor, purchase.currency)}`;
  return (
    <div className={box} role="status" aria-live="polite">
      <p className="text-sm text-muted">{summary}</p>
      {purchase.status === "paid" ? (
        <>
          <p className="mt-2 font-medium">Paiement confirmé. Votre offre est active.</p>
          <p className="mt-2 text-sm">
            <Link href="/" className="text-accent underline">
              Créer une adresse
            </Link>
          </p>
        </>
      ) : purchase.status === "pending" || purchase.status === "created" ? (
        <>
          <p className="mt-2 font-medium">En attente de la confirmation de Mepaye…</p>
          <p className="mt-2 text-sm text-muted">
            Un paiement Mobile Money peut prendre quelques minutes. Vous pouvez fermer cette page : l&apos;activation est
            automatique.
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 font-medium">
            {purchase.status === "refunded" ? "Ce paiement a été remboursé." : "Le paiement n'a pas abouti."}
          </p>
          <p className="mt-2 text-sm">
            Aucun accès n&apos;a été activé.{" "}
            <Link href="/tarifs" className="text-accent underline">
              Revenir aux tarifs
            </Link>
          </p>
        </>
      )}
      <p className="mt-3 text-xs text-muted">
        Référence : <span className="font-mono break-all">{purchase.reference}</span>
      </p>
    </div>
  );
}
