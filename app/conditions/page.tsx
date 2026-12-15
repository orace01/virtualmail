import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@/components/content/Article";
import { getSiteConfig } from "@/lib/config/site";

export const metadata: Metadata = {
  title: "Conditions d'utilisation et de vente",
  alternates: { canonical: "/conditions" },
  // Brouillon : retirer cette ligne après validation juridique.
  robots: { index: false, follow: true },
};

export default function TermsPage() {
  const { name } = getSiteConfig();
  return (
    <Article title="Conditions d'utilisation et de vente" draft>
      <p>Version : [À COMPLÉTER : date d&apos;entrée en vigueur]</p>

      <h2>1. Éditeur et objet</h2>
      <p>
        {name} est édité par [À COMPLÉTER] (voir les <Link href="/mentions-legales">mentions légales</Link>). Le service
        fournit des adresses e-mail temporaires qui reçoivent des messages pendant une durée limitée. Il ne permet pas d&apos;en
        envoyer. Utiliser le service vaut acceptation des présentes conditions.
      </p>

      <h2>2. Usages interdits</h2>
      <p>Il est interdit d&apos;utiliser le service, directement ou par l&apos;API, pour :</p>
      <ul>
        <li>le spam ou l&apos;inscription à des envois non sollicités ;</li>
        <li>l&apos;hameçonnage, l&apos;usurpation d&apos;identité ou toute fraude ;</li>
        <li>
          contourner les protections, limites, bannissements, listes de blocage ou règles d&apos;inscription d&apos;un service
          tiers, notamment créer plusieurs comptes lorsqu&apos;il l&apos;interdit ou profiter plusieurs fois d&apos;une offre ;
        </li>
        <li>recevoir, stocker ou diffuser des contenus illicites ;</li>
        <li>accéder à des comptes ou des données sans autorisation ;</li>
        <li>perturber le service ou dépasser volontairement ses limites.</li>
      </ul>

      <h2>3. Suspension</h2>
      <p>
        En cas d&apos;abus, de signalement fondé ou de risque pour le service, l&apos;éditeur peut refuser des messages,
        suspendre ou supprimer une adresse, un domaine, une clé API ou un compte, sans préavis lorsque l&apos;urgence
        l&apos;exige. Les abus peuvent être signalés par la <Link href="/contact">page de contact</Link>.
      </p>

      <h2>4. Limites du service</h2>
      <p>
        La réception des messages n&apos;est pas garantie et les adresses expirent. Le service ne doit pas être utilisé pour
        des comptes ou des informations importantes. Un site tiers peut refuser les domaines du service. L&apos;éditeur
        peut retirer un domaine. [À VALIDER : clause de responsabilité adaptée aux consommateurs et aux professionnels.]
      </p>

      <h2>5. Offres payantes et prix</h2>
      <p>
        Les offres sont des périodes prépayées, sans reconduction automatique. Leurs caractéristiques et leur prix, toutes
        taxes comprises, sont affichés sur la page <Link href="/tarifs">Tarifs</Link> avant le paiement. [À COMPLÉTER :
        régime de TVA ou mention de franchise.] Le paiement est traité par Mepaye ; l&apos;éditeur ne reçoit pas vos données
        de carte ni de compte Mobile Money. L&apos;offre est activée après confirmation du paiement par Mepaye.
      </p>

      <h2>6. Droit de rétractation et remboursement</h2>
      <p>
        L&apos;accès est fourni immédiatement après le paiement. Avant de payer, vous demandez expressément cette exécution
        immédiate et reconnaissez renoncer à votre droit de rétractation. Aucun remboursement n&apos;est accordé.
      </p>
      <p>
        Cette clause ne limite aucun droit impératif du consommateur, notamment la garantie légale de conformité en cas de
        défaut du service. [À VALIDER PAR UN JURISTE : conditions exactes de la renonciation pour un service numérique
        (article L221-28 du Code de la consommation en France) et droit applicable aux clients d&apos;autres pays.]
      </p>

      <h2>7. Compte et API</h2>
      <p>
        La connexion se fait par un lien envoyé par e-mail. Vous êtes responsable de l&apos;accès à votre boîte et de la
        confidentialité de vos clés API, que vous pouvez révoquer à tout moment. Vous pouvez supprimer votre compte depuis la
        page Compte.
      </p>

      <h2>8. Données personnelles</h2>
      <p>
        Voir la <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>

      <h2>9. Droit applicable et litiges</h2>
      <p>
        [À COMPLÉTER : droit applicable, tribunaux compétents, médiateur de la consommation et ses coordonnées.]
      </p>

      <h2>10. Modification</h2>
      <p>[À COMPLÉTER : modalités de modification des conditions et information des clients.]</p>
    </Article>
  );
}
