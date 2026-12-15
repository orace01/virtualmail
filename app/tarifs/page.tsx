import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PaidOffers, type Offer } from "@/components/pricing/PaidOffers";
import { PLAN_LIMITS, PRODUCT_DEFINITIONS } from "@/lib/config/plans";
import { getDb } from "@/lib/db/client";
import { listDomains } from "@/lib/domain/inboxes";
import { listPurchasableProducts } from "@/lib/domain/payments";
import { FREE_PLAN } from "@/lib/domain/plan";
import { formatAmount, formatDuration } from "@/lib/format";
import { errorSummary, logEvent } from "@/lib/log";

export const metadata: Metadata = {
  title: "Tarifs",
  description: "Offre gratuite, pass 24 heures, pass 7 jours et offre Pro avec API pour vos adresses e-mail temporaires.",
  alternates: { canonical: "/tarifs" },
};

/** Caractéristiques tirées des limites réellement appliquées par le serveur. */
function features(tier: "pass" | "pro", durationSeconds: number, hasPrivateDomains: boolean): string[] {
  const limits = PLAN_LIMITS[tier];
  const ttl = Math.min(limits.inboxTtlSeconds, durationSeconds);
  return [
    `Valable ${formatDuration(durationSeconds)}, sans reconduction automatique`,
    tier === "pass"
      ? `Adresses conservées jusqu'à la fin du pass (${formatDuration(ttl)} au plus)`
      : `Adresses conservées jusqu'à ${formatDuration(ttl)}`,
    `Jusqu'à ${limits.maxActiveInboxes} adresses actives`,
    `${limits.maxMessagesPerInbox} messages par adresse`,
    ...(limits.customLocalPart ? ["Choix du nom de l'adresse"] : []),
    ...(limits.privateDomains && hasPrivateDomains ? ["Domaines réservés aux offres payantes"] : []),
    ...(limits.apiAccess ? [`API REST (${limits.apiRequestsPerMinute} requêtes par minute et par clé)`, "Compte requis"] : []),
  ];
}

async function loadCatalog() {
  try {
    const db = getDb();
    const [products, domains] = await Promise.all([listPurchasableProducts(db), listDomains(db, FREE_PLAN)]);
    return { products, hasPrivateDomains: domains.some((d) => d.isPrivate) };
  } catch (err) {
    logEvent("error", "pricing_unavailable", { detail: errorSummary(err) });
    return { products: [], hasPrivateDomains: false };
  }
}

async function Offers() {
  await connection(); // Les prix viennent de la base : lus à chaque requête, jamais figés au build.
  const { products, hasPrivateDomains } = await loadCatalog();
  const offers: Offer[] = PRODUCT_DEFINITIONS.map((definition) => {
    const product = products.find((p) => p.code === definition.code);
    const sellable = product?.isActive && product.priceMinor !== null;
    const duration = product?.durationSeconds ?? definition.durationSeconds;
    return {
      code: definition.code,
      name: product?.name ?? definition.name,
      tier: definition.tier,
      price: sellable ? formatAmount(product.priceMinor!, product.currency) : null,
      features: features(definition.tier, duration, hasPrivateDomains),
    };
  });
  return <PaidOffers offers={offers} />;
}

export default function PricingPage() {
  const free = PLAN_LIMITS.free;
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10">
      <header className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-4xl font-extrabold">Tarifs</h1>
        <p className="max-w-3xl text-muted">
          L&apos;offre gratuite ne demande ni compte ni carte. Les offres payantes sont des périodes prépayées : aucun
          prélèvement automatique.
        </p>
      </header>

      <section aria-labelledby="gratuit" className="card p-5">
        <h2 id="gratuit" className="text-lg font-semibold">
          Gratuit
        </h2>
        <ul className="checks mt-3 flex flex-col gap-1.5 text-sm text-muted sm:flex-row sm:gap-8">
          <li>Adresses conservées {formatDuration(free.inboxTtlSeconds)}</li>
          <li>Jusqu&apos;à {free.maxActiveInboxes} adresses actives</li>
          <li>{free.maxMessagesPerInbox} messages par adresse</li>
        </ul>
        <p className="mt-5 text-sm">
          <Link href="/" className="btn btn-primary">
            Créer une adresse gratuite
          </Link>
        </p>
      </section>

      <section aria-labelledby="payantes" className="flex flex-col gap-4">
        <h2 id="payantes" className="mt-4 text-center text-2xl font-extrabold">
          Offres payantes
        </h2>
        <Suspense fallback={<p className="text-sm text-muted">Chargement des offres…</p>}>
          <Offers />
        </Suspense>
        <p className="mx-auto max-w-3xl text-center text-sm text-muted">
          Le paiement est effectué sur la page sécurisée de Mepaye, qui affiche les moyens de paiement disponibles.
          L&apos;offre est activée après confirmation du paiement. Aucune offre n&apos;est remboursable.
        </p>
      </section>
    </main>
  );
}
