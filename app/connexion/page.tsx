import type { Metadata } from "next";
import { LoginForm } from "@/components/account/LoginForm";

export const metadata: Metadata = {
  title: "Connexion",
  description: "Connexion sans mot de passe par lien envoyé par e-mail.",
  alternates: { canonical: "/connexion" },
  robots: { index: false, follow: true },
};

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Connexion</h1>
      <p className="text-sm text-muted">
        Un compte est nécessaire pour l&apos;offre Pro et l&apos;API, et permet de retrouver vos achats sur un autre
        appareil. Les adresses gratuites et les pass fonctionnent sans compte.
      </p>
      <LoginForm />
    </main>
  );
}
