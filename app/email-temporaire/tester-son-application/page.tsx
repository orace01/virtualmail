import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@/components/content/Article";

export const metadata: Metadata = {
  title: "Tester les e-mails de son application avec une adresse temporaire",
  description:
    "Vérifier les e-mails d'inscription, de code et de réinitialisation envoyés par vos propres applications, à la main ou par API.",
  alternates: { canonical: "/email-temporaire/tester-son-application" },
};

export default function TestingUseCasePage() {
  return (
    <Article title="Tester les e-mails de son application">
      <p>
        Avant de mettre en production, vérifiez que vos e-mails arrivent, que le code ou le lien est correct et que la mise
        en forme tient. Une adresse neuve par essai évite de polluer votre propre boîte.
      </p>
      <h2>À la main</h2>
      <ol>
        <li>
          Créez une adresse depuis la <Link href="/">page d&apos;accueil</Link>.
        </li>
        <li>Saisissez-la dans votre application et déclenchez l&apos;e-mail.</li>
        <li>Contrôlez l&apos;expéditeur, l&apos;objet, le texte, les liens et le résultat de l&apos;authentification (DMARC).</li>
      </ol>
      <h2>En automatique</h2>
      <p>
        Avec l&apos;offre Pro, votre suite de tests crée une adresse, déclenche l&apos;envoi puis lit le message par
        l&apos;<Link href="/api-docs">API</Link>. Interrogez la liste des messages à intervalles réguliers, avec un délai
        maximal, et supprimez l&apos;adresse à la fin du test.
      </p>
      <h2>Règles</h2>
      <ul>
        <li>Testez uniquement vos applications ou celles que vous êtes autorisé à tester.</li>
        <li>N&apos;utilisez pas de données de vrais clients dans vos essais.</li>
        <li>Ne créez pas de comptes en masse sur des services tiers.</li>
      </ul>
    </Article>
  );
}
