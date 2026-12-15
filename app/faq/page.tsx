import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@/components/content/Article";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { formatDuration } from "@/lib/format";

export const metadata: Metadata = {
  title: "Questions fréquentes",
  description: "Durée de vie des adresses, confidentialité, pièces jointes, paiement : les réponses sur l'e-mail temporaire.",
  alternates: { canonical: "/faq" },
};

/** Une seule source : le texte affiché et les données structurées sont strictement identiques. */
const FAQ: { q: string; a: string }[] = [
  {
    q: "Qu'est-ce qu'une adresse e-mail temporaire ?",
    a: "C'est une adresse jetable qui reçoit des messages pendant une durée limitée. Elle évite de donner votre adresse principale quand ce n'est pas nécessaire, et sert à tester les e-mails envoyés par vos applications.",
  },
  {
    q: "Faut-il créer un compte ?",
    a: "Non pour l'offre gratuite et les pass. Un compte, sans mot de passe, est nécessaire pour l'offre Pro et l'API, et permet de retrouver un achat sur un autre appareil.",
  },
  {
    q: "Combien de temps une adresse reste-t-elle active ?",
    a: `${formatDuration(PLAN_LIMITS.free.inboxTtlSeconds)} avec l'offre gratuite, jusqu'à la fin du pass avec un pass (${formatDuration(PLAN_LIMITS.pass.inboxTtlSeconds)} au plus) et jusqu'à ${formatDuration(PLAN_LIMITS.pro.inboxTtlSeconds)} avec l'offre Pro. L'adresse et ses messages sont ensuite supprimés.`,
  },
  {
    q: "Peut-on envoyer des e-mails depuis ces adresses ?",
    a: "Non. Le service reçoit des messages, il n'en envoie pas.",
  },
  {
    q: "Les pièces jointes sont-elles conservées ?",
    a: "Non. Seuls leur nom, leur type et leur taille sont indiqués.",
  },
  {
    q: "Qui peut lire les messages reçus ?",
    a: "Seul le navigateur ou le compte qui a créé l'adresse y accède par le site. L'exploitant du service a un accès technique aux données stockées, et l'e-mail n'est pas chiffré de bout en bout : n'utilisez pas ces adresses pour des informations sensibles.",
  },
  {
    q: "Peut-on récupérer une adresse expirée ?",
    a: "Les messages supprimés ne sont pas récupérables. Une adresse n'est jamais attribuée à une autre personne après expiration.",
  },
  {
    q: "Pourquoi certains sites refusent-ils les adresses temporaires ?",
    a: "Chaque site choisit les adresses qu'il accepte. Respectez ce choix : le service n'est pas conçu pour contourner les protections ou les règles d'inscription d'autres services.",
  },
  {
    q: "Pourquoi ne pas l'utiliser pour un compte important ?",
    a: "Une fois l'adresse expirée, vous ne pourrez plus recevoir les e-mails de récupération ou d'alerte du compte. Pour la banque, l'administration ou tout compte que vous voulez garder, utilisez une adresse permanente.",
  },
  {
    q: "La réception est-elle garantie ?",
    a: "Non. Un message peut être refusé, retardé ou perdu, par exemple s'il est trop volumineux, si la boîte est pleine ou si l'expéditeur bloque le domaine.",
  },
  {
    q: "Les offres payantes se renouvellent-elles automatiquement ?",
    a: "Non. Ce sont des périodes prépayées, sans prélèvement automatique. Aucune offre n'est remboursable, sous réserve des droits que la loi vous accorde.",
  },
];

export default function FaqPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
  return (
    <Article title="Questions fréquentes">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      {FAQ.map(({ q, a }) => (
        <section key={q}>
          <h2>{q}</h2>
          <p>{a}</p>
        </section>
      ))}
      <p>
        Voir aussi les <Link href="/tarifs">tarifs</Link> et la <Link href="/conditions">conditions d&apos;utilisation</Link>,
        ou <Link href="/contact">contactez-nous</Link>.
      </p>
    </Article>
  );
}
