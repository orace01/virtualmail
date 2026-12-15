import type { Metadata } from "next";
import Link from "next/link";
import { InboxApp } from "@/components/inbox/InboxApp";
import { Icon, type IconName } from "@/components/ui/Icon";
import { getSiteConfig } from "@/lib/config/site";

export function generateMetadata(): Metadata {
  return { alternates: { canonical: "/" } };
}

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "bolt", title: "Sans inscription", text: "Une adresse prête dès votre arrivée. Ni nom, ni mot de passe." },
  { icon: "code", title: "Codes repérés", text: "Les codes de vérification sont mis en avant, prêts à copier. À vérifier avant usage." },
  { icon: "link", title: "Liens transparents", text: "Le vrai domaine de chaque lien est affiché avant que vous l'ouvriez." },
  { icon: "image", title: "Images distantes bloquées", text: "Les traceurs d'ouverture cachés dans les images ne sont pas chargés." },
  { icon: "trash", title: "Suppression automatique", text: "À l'expiration, l'adresse et ses messages disparaissent. Ou avant, si vous le demandez." },
  { icon: "key", title: "API pour vos tests", text: "Créez une adresse et lisez les messages depuis votre suite de tests, avec l'offre Pro." },
];

const STEPS = [
  { title: "Copiez l'adresse", text: "Elle est liée à votre navigateur, pas à votre identité." },
  { title: "Recevez vos messages", text: "Ils s'affichent tout seuls, sans recharger la page." },
  { title: "Tout disparaît", text: "Passé le délai, les messages sont supprimés." },
];

const QUESTIONS = [
  { q: "Faut-il créer un compte ?", a: "Non pour l'offre gratuite et les pass. Un compte est nécessaire pour l'offre Pro et l'API." },
  { q: "Puis-je envoyer des e-mails ?", a: "Non. Le service reçoit des messages, il n'en envoie pas." },
  { q: "Les pièces jointes sont-elles conservées ?", a: "Non. Seuls leur nom, leur type et leur taille sont indiqués." },
  {
    q: "Puis-je l'utiliser pour un compte important ?",
    a: "Mieux vaut pas : une fois l'adresse expirée, vous ne recevrez plus les e-mails de récupération.",
  },
];

export default function Home() {
  const site = getSiteConfig();
  return (
    <main className="flex w-full flex-col gap-24 pb-4 pt-6">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4">
        <section className="flex flex-col items-center gap-3 text-center">
          <h1 className="max-w-3xl text-3xl font-extrabold leading-tight sm:text-4xl">
            Adresse <span className="whitespace-nowrap">e-mail</span> temporaire, <span className="text-accent">sans inscription</span>
          </h1>
          <p className="max-w-2xl text-muted">
            Protégez votre adresse principale du spam et testez les e-mails de vos applications. Tout est supprimé à
            l&apos;expiration.
          </p>
        </section>

        <InboxApp />
      </div>

      <section aria-labelledby="atouts" className="mx-auto w-full max-w-6xl px-4">
        <h2 id="atouts" className="mb-10 text-center text-3xl font-extrabold">
          Une boîte jetable, <span className="text-air">pensée avec soin</span>
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <li key={feature.title} className="card p-6 transition hover:-translate-y-1">
              <span
                className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl text-background ${index % 2 ? "bg-air" : "bg-accent"}`}
              >
                <Icon name={feature.icon} className="h-6 w-6" />
              </span>
              <h3 className="text-lg font-bold">{feature.title}</h3>
              <p className="mt-1 text-sm text-muted">{feature.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="comment" className="border-y border-border bg-surface">
        <div className="mx-auto w-full max-w-6xl px-4 py-16">
          <h2 id="comment" className="mb-10 text-center text-3xl font-extrabold">
            Comment ça marche
          </h2>
          <ol className="grid gap-10 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex flex-col items-center text-center">
                <span
                  aria-hidden="true"
                  className="mb-4 flex h-16 w-14 -rotate-6 items-center justify-center rounded-md border-2 border-dashed border-accent font-display text-2xl font-extrabold text-accent"
                >
                  {index + 1}
                </span>
                <h3 className="text-xl font-bold">{step.title}</h3>
                <p className="mt-1 max-w-60 text-sm text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="pour-qui" className="mx-auto w-full max-w-6xl px-4">
        <h2 id="pour-qui" className="mb-10 text-center text-3xl font-extrabold">
          Pour qui ?
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {[
            {
              href: "/email-temporaire/proteger-sa-vie-privee",
              icon: "shield" as const,
              title: "Protéger sa vie privée",
              text: "Pour un document ou un essai ponctuel, évitez d'ajouter votre adresse principale à une liste de plus.",
            },
            {
              href: "/email-temporaire/tester-son-application",
              icon: "code" as const,
              title: "Tester son application",
              text: "Vérifiez les e-mails d'inscription, de code et de réinitialisation, à la main ou par API.",
            },
          ].map((card) => (
            <Link key={card.href} href={card.href} className="card group flex gap-5 p-7 transition hover:border-accent">
              <Icon name={card.icon} className="h-10 w-10 text-accent" />
              <span>
                <span className="block font-display text-xl font-bold">{card.title}</span>
                <span className="mt-1 block text-sm text-muted">{card.text}</span>
                <span className="mt-3 block text-sm font-semibold text-accent group-hover:underline">En savoir plus →</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="questions" className="mx-auto w-full max-w-3xl px-4">
        <h2 id="questions" className="mb-8 text-center text-3xl font-extrabold">
          Questions fréquentes
        </h2>
        <div className="card divide-y divide-border">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group px-6 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {q}
                <span aria-hidden="true" className="text-2xl text-accent transition group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-2 text-sm text-muted">{a}</p>
            </details>
          ))}
        </div>
        <p className="mt-4 text-center text-sm">
          <Link href="/faq" className="text-accent underline">
            Toutes les questions
          </Link>
        </p>
      </section>

      <section aria-labelledby="usage" className="mx-auto w-full max-w-6xl px-4">
        <div className="card overflow-hidden">
          <div className="airmail" aria-hidden="true" />
          <div className="flex flex-col items-center gap-4 p-8 text-center sm:p-12">
            <h2 id="usage" className="text-3xl font-extrabold">
              Besoin de plus de temps ?
            </h2>
            <p className="max-w-xl text-muted">
              Des pass prépayés et une offre Pro avec API, sans prélèvement automatique.
            </p>
            <Link href="/tarifs" className="btn btn-primary px-8 py-3.5 text-base">
              Voir les offres
            </Link>
            <p className="mt-4 max-w-2xl text-xs text-muted">
              {site.name} ne permet pas d&apos;envoyer d&apos;e-mails. Il est interdit de l&apos;utiliser pour le spam,
              l&apos;hameçonnage, la fraude, ou pour contourner les règles et protections d&apos;autres services.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
