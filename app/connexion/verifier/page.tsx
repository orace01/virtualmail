import type { Metadata } from "next";
import { VerifyLogin } from "@/components/account/VerifyLogin";

export const metadata: Metadata = {
  title: "Confirmer la connexion",
  robots: { index: false, follow: false },
};

export default function VerifyPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Confirmer la connexion</h1>
      <VerifyLogin />
    </main>
  );
}
