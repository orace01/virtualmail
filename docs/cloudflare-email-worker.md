# Cloudflare Email Worker ↔ VirtualMail : document de travail

> **Statut : contrat v1 implémenté** dans `worker/` et dans `POST /api/webhooks/inbound`, et vérifié par un test de contrat (`worker/test`). La section 1 reprend la documentation officielle de Cloudflare ; la section 2 est un **contrat défini par VirtualMail**, et non par Cloudflare. Les points de la section 4 restent à confirmer lors du premier déploiement.

- **Sources consultées le 2026-12-15** :
  - <https://developers.cloudflare.com/email-service/api/route-emails/email-handler/> (anciennement `/email-routing/email-workers/runtime-api/`)
  - <https://developers.cloudflare.com/email-service/platform/limits/>
  - <https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/>

---

## 1. Ce que la documentation Cloudflare confirme

### 1.1 Gestionnaire et objet `message`

Signature du gestionnaire : `async email(message, env, ctx): Promise<void>`.

| Membre | Type | Description officielle |
|---|---|---|
| `from` | `string` | Expéditeur de l'**enveloppe** (MAIL FROM) |
| `to` | `string` | Destinataire de l'**enveloppe** (RCPT TO), un seul par invocation |
| `headers` | `Headers` | En-têtes (Subject, Message-ID…) |
| `raw` | `ReadableStream` | Message MIME brut. **Lisible une seule fois** : le parser une fois et réutiliser le résultat. |
| `rawSize` | `number` | Taille brute en octets |
| `canBeForwarded` | `boolean` | Le message peut-il être transféré ? |
| `setReject(reason)` | `void` | Rejet avec une erreur SMTP **5xx permanente**. Le serveur expéditeur ne doit pas réessayer. |
| `forward(rcptTo, headers?)` | `Promise` | Transfert vers une adresse vérifiée. Non utilisé. |
| `reply(message)` | `Promise` | Réponse. **Non utilisé : VirtualMail n'envoie jamais de message sortant depuis une boîte.** |

### 1.2 Erreurs et réessais

- Si le gestionnaire lève une exception, Cloudflare répond par une erreur SMTP **4xx temporaire**, et le serveur expéditeur réessaie selon sa propre politique.
- Un réessai peut réinvoquer le gestionnaire pour un message déjà traité, par exemple si l'expéditeur a expiré pendant l'attente de la réponse. **Le traitement doit donc être idempotent.**
- La doc ne décrit aucun réessai effectué par Cloudflare lui-même.

### 1.3 Limites

- **Taille maximale d'un message entrant : 25 Mio.** Au-delà, le message est rejeté.
- Les Workers qui traitent des e-mails sont soumis aux limites CPU et mémoire standard des Workers. La doc précise que sur le plan Workers Free, un gestionnaire complexe peut dépasser ces limites (erreur `EXCEEDED_CPU`). Aucune valeur chiffrée n'est donnée pour les e-mails.
- Au plus 200 règles de routage par domaine, et 30 domaines par zone (Email Routing et Email Sending confondus).

### 1.4 Routage

- La règle **catch-all** applique son action (envoyer à un Worker, par exemple) à tout message adressé au domaine qui ne correspond à aucune règle nommée active. Les règles nommées sont prioritaires.
- **Le catch-all ne couvre que le domaine apex.** Pour un sous-domaine, il faut lister chaque adresse littérale. Les adresses aléatoires doivent donc vivre sur un domaine apex : `xyz@exemple.com` fonctionne, `xyz@mail.exemple.com` ne fonctionne pas.
- Avec Wrangler (version 4.113.0 ou plus), l'entrée `"*@exemple.com"` dans `addresses` configure le catch-all.

### 1.5 Analyse MIME

Cloudflare recommande `postal-mime` :

```ts
import PostalMime from "postal-mime";
const email = await PostalMime.parse(message.raw);
```

### 1.6 Authentification de l'expéditeur

- Lorsque Cloudflare est le MX, Email Routing vérifie SPF, DKIM et DMARC, puis **ajoute en tête** un en-tête `Authentication-Results` (authserv-id `mx.cloudflare.net`).
- La doc demande de ne pas se fier à `message.headers.get("authentication-results")`. Il faut lire le **premier** champ `Authentication-Results` du message brut et vérifier que son authserv-id vaut `mx.cloudflare.net`. Sinon, les résultats sont considérés comme indisponibles.

---

## 2. Contrat Worker → application (défini par VirtualMail, version 1)

### 2.1 Requête

`POST {APP_URL}/api/webhooks/inbound`

En-têtes :
- `Content-Type: application/json`
- `x-webhook-secret: <INBOUND_WEBHOOK_SECRET>` (même valeur, côté Worker en *secret* Wrangler et côté application en variable serveur)

Le Worker analyse le MIME lui-même et n'envoie que les champs nécessaires. Le message brut n'est pas transmis.

```jsonc
{
  "version": 1,
  "dedupKey": "<sha256 hex, voir 2.3>",
  "envelope": {
    "from": "bounce@expediteur.example",   // message.from
    "to": "abc123@domaine-boites.example"  // message.to, en minuscules
  },
  "messageId": "<id@expediteur.example>",  // ou null
  "from": { "address": "noreply@expediteur.example", "name": "Service X" }, // en-tête From, ou null
  "subject": "Votre code",                 // 998 caractères au plus, ou null
  "date": "2026-12-15T10:00:00.000Z",      // en-tête Date normalisé, ou null
  "text": "…",                             // 128 000 octets UTF-8 au plus, ou null
  "html": "…",                             // 512 000 octets UTF-8 au plus, NON nettoyé, ou null
  "truncated": false,                      // true si text ou html a été tronqué
  "attachments": [                         // métadonnées seulement, 20 au plus, aucun contenu
    { "filename": "facture.pdf", "mimeType": "application/pdf", "size": 48213 }
  ],
  "rawSize": 52344,
  "auth": { "spf": "pass", "dkim": "pass", "dmarc": "pass" } // ou null si indisponible (voir 1.6)
}
```

- Taille maximale du corps acceptée par l'application : **2 Mio**. L'échappement JSON peut faire grossir le HTML, d'où la marge.
- `html` arrive **non fiable**. L'application le nettoie avant tout stockage destiné à l'affichage.
- `auth` sert uniquement à afficher un avertissement du type « expéditeur non authentifié ». Il n'accorde jamais aucun droit.

### 2.2 Réponses de l'application et réaction du Worker

| Réponse | Sens | Réaction du Worker |
|---|---|---|
| `200 {"status":"stored"}` | Message enregistré | Fin |
| `200 {"status":"duplicate"}` | Déjà reçu (même `dedupKey`) | Fin |
| `404` | Adresse inconnue, expirée, suspendue, ou domaine inactif | `setReject("Adresse inconnue ou expirée")` (5xx) |
| `429` | Quota de messages de la boîte atteint | `setReject("Boîte pleine")` (5xx) |
| `413` / `422` | Payload trop gros ou invalide (bug du Worker) | Journal d'erreur sans contenu, puis `setReject(...)` |
| `401` | Secret refusé (erreur de configuration) | **Exception** : 4xx temporaire, l'expéditeur réessaiera après correction |
| `5xx`, délai dépassé, erreur réseau | Panne de l'application | **Exception** : 4xx temporaire |

Les rejets se font avant l'appel lorsque c'est possible : un `rawSize` supérieur à la limite configurée entraîne directement `setReject`, sans lire le flux.

### 2.3 Clé d'idempotence `dedupKey`

`dedupKey = sha256( lower(envelope.to) + "\n" + base )`, où `base` vaut :

- `"mid:" + Message-ID` normalisé (sans `<>`, espaces supprimés), s'il est présent ;
- sinon `"content:" + sha256(lower(from.address) + "\n" + subject + "\n" + date + "\n" + text + "\n" + html)`.

Le hash du message brut n'est pas retenu, car Cloudflare ajoute des en-têtes (`Authentication-Results`, `Received`) qui peuvent varier d'un réessai à l'autre.

Côté application, une contrainte unique `(inbox_id, dedup_key)` sur `messages`, combinée à `INSERT … ON CONFLICT DO NOTHING`, garantit qu'un message n'est enregistré qu'une fois.

### 2.4 Tâches planifiées (proposition, selon l'hébergement retenu)

Le même Worker peut porter un gestionnaire `scheduled` (Cron Triggers) qui appelle toutes les 5 minutes :
- `POST {APP_URL}/api/cron/cleanup`
- `POST {APP_URL}/api/cron/check-payments`

Chaque appel porte `Authorization: Bearer <CRON_SECRET>`. Cette solution rend la planification indépendante de l'hébergeur. Si l'hébergeur fournit un cron suffisant, on peut l'utiliser à la place.

---

## 3. Configuration prévue côté Cloudflare (rien n'est fait à ce stade)

1. Ajouter le ou les **domaines de boîtes** dans Cloudflare : Email Routing exige que Cloudflare gère le DNS de la zone.
2. Activer Email Routing sur chaque domaine. Cloudflare propose alors ses enregistrements MX, SPF et DKIM : il faut les **documenter avant de les appliquer** (valeur actuelle, valeur proposée, impact, retour arrière).
3. Déployer le Worker (`worker/`) avec deux secrets Wrangler, `INBOUND_WEBHOOK_SECRET` et `APP_URL`.
4. Créer la règle catch-all `*@<domaine>` → « Send to a Worker ».
5. Ne jamais créer de règle `forward` ni de `reply` depuis ce Worker.

---

## 4. À confirmer

| # | Point | Comment |
|---|---|---|
| C1 | Un même Worker peut-il recevoir le catch-all de **plusieurs zones** du même compte ? (Non documenté sur les pages lues.) | Test sur deux zones, ou doc Workers. |
| C2 | `fetch()` sortant depuis le gestionnaire `email` : la page lue ne l'aborde pas. Limites de sous-requêtes et durée maximale d'exécution ? | Doc des limites Workers, plus un test réel. |
| C3 | Plan Workers Free ou Paid : marge CPU pour `postal-mime` sur des messages proches de 25 Mio. | Test de charge. Prévoir un rejet anticipé au-delà d'un seuil (5 Mio proposé). |
| C4 | Cloudflare rejette-t-il d'office un message dont le DMARC échoue ? (Non documenté.) | Test. |
| C5 | Délai de propagation et comportement en cas d'indisponibilité prolongée de l'application (combien de temps les expéditeurs réessaient-ils ?). | Variable selon l'expéditeur : à documenter dans la politique de service. |
| C6 | Domaines réellement disponibles pour les boîtes, et zone qui portera le site et l'e-mail transactionnel. | Décision du propriétaire du projet (voir le plan). |
