import { getSiteConfig } from "@/lib/config/site";

// Page provisoire : la page d'accueil réelle (création immédiate d'une boîte) arrive à l'étape 2.
export default function Home() {
  const site = getSiteConfig();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{site.name}</h1>
      <p className="text-muted">
        Adresses e-mail temporaires et alias pour protéger votre adresse principale et tester vos propres
        applications.
      </p>
      <p className="rounded-md border border-border bg-surface px-4 py-3 text-sm text-muted">
        Service en cours de construction.
      </p>
    </main>
  );
}
