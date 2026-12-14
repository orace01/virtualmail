import type { Metadata } from "next";
import Link from "next/link";
import { InboxApp } from "@/components/inbox/InboxApp";
import { getSiteConfig } from "@/lib/config/site";

export function generateMetadata(): Metadata {
  return { alternates: { canonical: "/" } };
}

export default function Home() {
  const site = getSiteConfig();
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Adresse e-mail temporaire, sans inscription</h1>
        <p className="max-w-3xl text-muted">
          Recevez des e-mails sur une adresse jetable pour protéger votre adresse principale du spam, ou pour tester les
          e-mails envoyés par vos propres applications. L&apos;adresse et ses messages sont supprimés automatiquement à
          l&apos;expiration.
        </p>
      </section>

      <InboxApp />

      <section aria-labelledby="comment" className="grid gap-6 sm:grid-cols-3">
        <h2 id="comment" className="sr-only">
          Comment ça marche
        </h2>
        <div>
          <h3 className="font-medium">1. Générez une adresse</h3>
          <p className="text-sm text-muted">Un clic suffit. L&apos;adresse est liée à votre navigateur, pas à votre identité.</p>
        </div>
        <div>
          <h3 className="font-medium">2. Recevez vos messages</h3>
          <p className="text-sm text-muted">
            Ils s&apos;affichent automatiquement. Les codes de vérification et les liens sont repérés pour vous, à vérifier.
          </p>
        </div>
        <div>
          <h3 className="font-medium">3. Tout disparaît</h3>
          <p className="text-sm text-muted">
            À l&apos;expiration, l&apos;adresse et les messages sont supprimés. Vous pouvez aussi tout supprimer vous-même.
          </p>
        </div>
      </section>

      <section aria-labelledby="usage" className="flex flex-col gap-2">
        <h2 id="usage" className="text-xl font-semibold">
          Un usage responsable
        </h2>
        <p className="max-w-3xl text-sm text-muted">
          {site.name} sert à limiter la diffusion de votre adresse personnelle et à tester vos propres services. Il ne
          permet pas d&apos;envoyer d&apos;e-mails. Il est interdit de l&apos;utiliser pour le spam, l&apos;hameçonnage, la
          fraude, ou pour contourner les conditions, limites ou protections d&apos;autres services. Certains sites refusent
          les adresses temporaires : respectez leur choix.
        </p>
        <p className="text-sm">
          <Link href="/email-temporaire/proteger-sa-vie-privee" className="text-accent underline">
            Protéger sa vie privée
          </Link>
          {" · "}
          <Link href="/email-temporaire/tester-son-application" className="text-accent underline">
            Tester son application
          </Link>
          {" · "}
          <Link href="/tarifs" className="text-accent underline">
            Offres et tarifs
          </Link>
        </p>
      </section>
    </main>
  );
}
