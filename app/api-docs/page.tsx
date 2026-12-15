import type { Metadata } from "next";
import Link from "next/link";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { getSiteConfig } from "@/lib/config/site";
import { formatDuration } from "@/lib/format";

export const metadata: Metadata = {
  title: "API d'e-mails temporaires pour vos tests",
  description:
    "API REST pour créer une adresse e-mail temporaire et lire les messages reçus : tests automatisés d'inscription, de codes de vérification et d'e-mails transactionnels de vos applications.",
  alternates: { canonical: "/api-docs" },
};

function Code({ children }: { children: string }) {
  return (
    <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-surface p-4 font-mono text-xs leading-relaxed">
      <code>{children}</code>
    </pre>
  );
}

const ERRORS: [string, string, string][] = [
  ["401", "missing_api_key, invalid_api_key", "Clé absente, inconnue ou révoquée."],
  ["403", "plan_required, account_suspended, domain_not_allowed", "Offre Pro inactive, compte suspendu ou domaine non autorisé."],
  ["404", "inbox_not_found, message_not_found, domain_not_found", "Ressource inconnue, expirée ou appartenant à un autre compte."],
  ["409", "address_unavailable", "Nom d'adresse déjà attribué."],
  ["413, 415, 422", "payload_too_large, unsupported_media_type, invalid_request", "Requête mal formée."],
  ["429", "rate_limited, too_many_active", "Limite atteinte : attendez la valeur de Retry-After."],
];

export default function ApiDocsPage() {
  const base = new URL("/api/v1", getSiteConfig().url).toString();
  const pro = PLAN_LIMITS.pro;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-extrabold">API d&apos;e-mails temporaires</h1>
        <p className="text-muted">
          Créez une adresse, déclenchez l&apos;e-mail depuis votre application, puis lisez le message reçu. Conçue pour
          tester vos propres services. L&apos;API reçoit des e-mails ; elle n&apos;en envoie pas.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Authentification</h2>
        <p className="text-sm">
          Une offre{" "}
          <Link href="/tarifs" className="text-accent underline">
            Pro
          </Link>{" "}
          active est nécessaire. Créez une clé dans{" "}
          <Link href="/compte" className="text-accent underline">
            votre compte
          </Link>{" "}
          et envoyez-la dans l&apos;en-tête <code className="font-mono">x-api-key</code>. Gardez-la côté serveur : l&apos;API
          ne renvoie pas d&apos;en-têtes CORS.
        </p>
        <Code>{`export VM_KEY="vmk_votre_cle"`}</Code>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Créer une adresse</h2>
        <p className="text-sm">
          <code className="font-mono">POST /inbox</code>. Le corps est optionnel : <code className="font-mono">domain</code>{" "}
          et <code className="font-mono">localPart</code> (3 à 40 caractères : a-z, 0-9, point, tiret, tiret bas).
        </p>
        <Code>{`curl -X POST ${base}/inbox \\
  -H "x-api-key: $VM_KEY" \\
  -H "content-type: application/json" \\
  -d '{"localPart": "essai-inscription"}'

HTTP/1.1 201 Created
{
  "address": "essai-inscription@exemple.tld",
  "createdAt": "2027-01-15T10:00:00.000Z",
  "expiresAt": "2027-02-14T10:00:00.000Z"
}`}</Code>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Lister les messages</h2>
        <p className="text-sm">
          <code className="font-mono">GET /inbox/{"{address}"}/messages</code> : les 50 plus récents.{" "}
          <code className="font-mono">codes</code> contient un code probable : vérifiez-le.
        </p>
        <Code>{`curl ${base}/inbox/essai-inscription@exemple.tld/messages \\
  -H "x-api-key: $VM_KEY"

{
  "address": "essai-inscription@exemple.tld",
  "expiresAt": "2027-02-14T10:00:00.000Z",
  "messages": [
    {
      "id": "8f0e6a52-3f1d-4a57-9c1e-2b6f4f7d9a10",
      "from": { "address": "no-reply@votre-app.tld", "name": "Votre application" },
      "subject": "Votre code de vérification",
      "receivedAt": "2027-01-15T10:00:12.000Z",
      "read": false,
      "preview": "Votre code est 481 209. Il expire dans 10 minutes.",
      "codes": ["481209"],
      "hasHtml": true,
      "attachmentCount": 0,
      "senderWarning": null
    }
  ]
}`}</Code>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Lire un message</h2>
        <p className="text-sm">
          <code className="font-mono">GET /inbox/{"{address}"}/messages/{"{id}"}</code> ajoute{" "}
          <code className="font-mono">text</code>, <code className="font-mono">html</code> (assaini, à afficher uniquement
          dans un cadre isolé), <code className="font-mono">links</code>, <code className="font-mono">attachments</code>{" "}
          (métadonnées seulement), <code className="font-mono">auth</code> et <code className="font-mono">truncated</code>.
          N&apos;ouvrez jamais automatiquement un lien reçu.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Supprimer une adresse</h2>
        <Code>{`curl -X DELETE ${base}/inbox/essai-inscription@exemple.tld \\
  -H "x-api-key: $VM_KEY"

HTTP/1.1 204 No Content`}</Code>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Limites</h2>
        <ul className="list-disc pl-5 text-sm">
          <li>
            {pro.apiRequestsPerMinute} requêtes par minute et par clé (en-têtes{" "}
            <code className="font-mono">X-RateLimit-Limit</code>, <code className="font-mono">-Remaining</code>,{" "}
            <code className="font-mono">-Reset</code>).
          </li>
          <li>
            {pro.inboxCreatesPerHour} créations d&apos;adresses par heure et {pro.maxActiveInboxes} adresses actives par
            compte.
          </li>
          <li>
            Adresses conservées jusqu&apos;à {formatDuration(pro.inboxTtlSeconds)}, sans dépasser la fin de l&apos;offre.
          </li>
          <li>{pro.maxMessagesPerInbox} messages par adresse.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Erreurs</h2>
        <Code>{`{ "error": { "code": "inbox_not_found", "message": "Adresse inconnue ou expirée." } }`}</Code>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-4 font-normal">HTTP</th>
                <th className="py-1 pr-4 font-normal">Codes</th>
                <th className="py-1 font-normal">Signification</th>
              </tr>
            </thead>
            <tbody>
              {ERRORS.map(([status, codes, meaning]) => (
                <tr key={status} className="border-t border-border align-top">
                  <td className="py-1 pr-4">{status}</td>
                  <td className="py-1 pr-4 font-mono text-xs">{codes}</td>
                  <td className="py-1">{meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Usage autorisé</h2>
        <p className="text-sm text-muted">
          Utilisez l&apos;API pour vos applications ou celles que vous êtes autorisé à tester. La création de comptes en
          masse sur des services tiers, le contournement de leurs protections, le spam et la fraude sont interdits et
          entraînent la suspension du compte (voir les{" "}
          <Link href="/conditions" className="underline">
            conditions
          </Link>
          ).
        </p>
      </section>
    </main>
  );
}
