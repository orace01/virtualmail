import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@/components/content/Article";
import { getContactEmail } from "@/lib/config/contact";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { RETENTION } from "@/lib/domain/cleanup";
import { formatDuration } from "@/lib/format";

export const metadata: Metadata = {
  title: "Politique de confidentialité",
  alternates: { canonical: "/confidentialite" },
  // Brouillon : retirer cette ligne après validation juridique.
  robots: { index: false, follow: true },
};

export default function PrivacyPage() {
  const email = getContactEmail();
  return (
    <Article title="Politique de confidentialité" draft>
      <p>Version : [À COMPLÉTER : date]</p>

      <h2>Responsable du traitement</h2>
      <p>
        [À COMPLÉTER : identité et adresse]. Contact : {email ?? "[À COMPLÉTER]"}. [À VALIDER : désignation d&apos;un délégué à la
        protection des données.]
      </p>

      <h2>Données traitées</h2>
      <ul>
        <li>
          <strong>Messages reçus</strong> : expéditeur, destinataire, objet, date, contenu, résultat d&apos;authentification,
          nom et taille des pièces jointes (les fichiers ne sont pas conservés). Ils peuvent contenir des données
          personnelles, y compris de tiers, et des codes à usage unique.
        </li>
        <li><strong>Adresses temporaires</strong> et une empreinte de chaque adresse déjà attribuée, pour ne jamais la réattribuer.</li>
        <li><strong>Compte</strong> (facultatif) : adresse e-mail, offres, clés API (empreintes seulement).</li>
        <li><strong>Achats</strong> : e-mail de l&apos;acheteur, offre, montant, dates, références. Aucune donnée de carte ni de Mobile Money.</li>
        <li><strong>Technique</strong> : empreinte non réversible de l&apos;adresse IP pour limiter les abus, journaux sans contenu de message.</li>
        <li><strong>Signalements d&apos;abus</strong> : contenu du formulaire.</li>
      </ul>

      <h2>Finalités et bases légales</h2>
      <p>
        Fournir le service et les achats (exécution du contrat) ; prévenir les abus et sécuriser (intérêt légitime) ; respecter
        les obligations comptables et légales (obligation légale). [À VALIDER]
      </p>

      <h2>Durées de conservation</h2>
      <ul>
        <li>
          Adresses et messages : jusqu&apos;à l&apos;expiration de l&apos;adresse ({formatDuration(PLAN_LIMITS.free.inboxTtlSeconds)}{" "}
          en offre gratuite, {formatDuration(PLAN_LIMITS.pro.inboxTtlSeconds)} au plus en offre Pro), puis suppression par une
          tâche automatique.
        </li>
        <li>Sessions anonymes : 30 jours après la dernière visite.</li>
        <li>Compteurs anti-abus : {RETENTION.rateLimitsHours} heures.</li>
        <li>Liens de connexion : {RETENTION.loginTokensHours} heures après leur expiration.</li>
        <li>Notifications de paiement : {RETENTION.webhookEventsDays} jours.</li>
        <li>Journal d&apos;audit et signalements clos : {RETENTION.auditLogDays} jours.</li>
        <li>Compte : jusqu&apos;à sa suppression. [À COMPLÉTER : suppression des comptes inactifs.]</li>
        <li>Achats : [À COMPLÉTER : durée légale de conservation comptable].</li>
        <li>Empreintes des adresses attribuées : [À VALIDER : durée].</li>
        <li>Sauvegardes et journaux des hébergeurs : [À COMPLÉTER : durées des prestataires].</li>
      </ul>

      <h2>Prestataires</h2>
      <ul>
        <li>Hébergement du site : Vercel.</li>
        <li>Base de données : [À COMPLÉTER : prestataire et région].</li>
        <li>Réception des e-mails : Cloudflare.</li>
        <li>Envoi des e-mails de connexion et d&apos;achat : Resend.</li>
        <li>Paiement : Mepaye.</li>
      </ul>
      <p>[À VALIDER : contrats de sous-traitance et garanties pour les transferts hors Union européenne.]</p>

      <h2>Cookies</h2>
      <p>
        Un seul cookie, strictement nécessaire : il relie votre navigateur à vos adresses et à votre compte. Aucun cookie
        publicitaire ni de mesure d&apos;audience.
      </p>

      <h2>Vos droits</h2>
      <p>
        Accès, rectification, effacement, limitation, opposition et portabilité, en écrivant à l&apos;adresse ci-dessus. Vous
        pouvez supprimer vos adresses et votre compte vous-même. En France, vous pouvez saisir la CNIL ; ailleurs,
        l&apos;autorité de protection des données de votre pays.
      </p>
      <p>
        Pour signaler un abus : <Link href="/contact">page de contact</Link>.
      </p>
    </Article>
  );
}
