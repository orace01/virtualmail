import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@/components/content/Article";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { formatDuration } from "@/lib/format";

export const metadata: Metadata = {
  title: "E-mail temporaire pour protéger sa vie privée",
  description:
    "Quand utiliser une adresse e-mail jetable pour limiter le spam et la diffusion de votre adresse principale, et quand l'éviter.",
  alternates: { canonical: "/email-temporaire/proteger-sa-vie-privee" },
};

export default function PrivacyUseCasePage() {
  return (
    <Article title="Protéger son adresse principale avec un e-mail temporaire">
      <p>
        Chaque formulaire qui reçoit votre adresse peut la conserver, la partager ou la laisser fuiter. Pour un besoin
        ponctuel, une adresse temporaire évite d&apos;ajouter votre adresse principale à une liste de plus.
      </p>
      <h2>Quand c&apos;est utile</h2>
      <ul>
        <li>Recevoir un document ou un lien ponctuel dont vous n&apos;aurez plus besoin.</li>
        <li>Essayer un service qui accepte les adresses temporaires avant de vous engager.</li>
        <li>Éviter de recevoir des e-mails commerciaux sur votre adresse personnelle.</li>
      </ul>
      <h2>Quand l&apos;éviter</h2>
      <ul>
        <li>Banque, santé, administration, emploi : vous devez pouvoir recevoir les messages plus tard.</li>
        <li>Tout compte que vous voulez récupérer un jour : l&apos;adresse disparaît.</li>
        <li>Toute information sensible : l&apos;e-mail n&apos;est pas chiffré de bout en bout.</li>
        <li>Un service qui interdit les adresses temporaires : respectez sa règle.</li>
      </ul>
      <h2>Ce que le service fait</h2>
      <ul>
        <li>Une adresse sans inscription, conservée {formatDuration(PLAN_LIMITS.free.inboxTtlSeconds)} avec l&apos;offre gratuite.</li>
        <li>Les images distantes des messages sont bloquées, pour limiter le pistage à l&apos;ouverture.</li>
        <li>Dans le message affiché, les liens ne sont pas cliquables : ils sont listés à part avec leur domaine, à vérifier avant de les ouvrir.</li>
        <li>Suppression à l&apos;expiration, ou immédiatement quand vous le demandez.</li>
      </ul>
      <p>
        Une adresse temporaire ne rend pas anonyme : votre adresse IP et votre navigateur restent visibles des sites que
        vous visitez. Détails dans la <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>
      <p>
        <Link href="/">Créer une adresse temporaire</Link>
      </p>
    </Article>
  );
}
