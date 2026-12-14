import type { Metadata } from "next";
import { Suspense } from "react";
import { PaymentReturn } from "@/components/pricing/PaymentReturn";

export const metadata: Metadata = {
  title: "Votre paiement",
  robots: { index: false, follow: false },
};

export default function PaymentReturnPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Votre paiement</h1>
      <Suspense fallback={<p className="text-muted">Chargement…</p>}>
        <PaymentReturn />
      </Suspense>
    </main>
  );
}
