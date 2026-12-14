# API Mepaye : référence d'intégration pour VirtualMail

- **Sources officielles** : <https://mepaye.com/developpeur/docs> (API Paiement) et <https://mepaye.com/developpeur/docs/produits> (API Produits, non utilisée par VirtualMail).
- **Consultées le** : 2026-12-15. Les deux pages ont été lues en entier (HTTP 200, sans connexion).
- **Non consultées** : les pages du tableau de bord (`/app/developpeur`, `/app/webhooks`, `/app/parametres/api`), qui demandent un compte.

**Règle d'usage.** `lib/mepaye.ts` n'utilise que ce qui figure en section 1. Un point de la section 2 bloque la fonctionnalité qui en dépend. Pour le débloquer, il faut une confirmation écrite du support Mepaye ou une observation en mode test, consignée ici avec sa date et sa méthode. Ne rien déduire par analogie avec d'autres prestataires.

---

## 1. Ce que la documentation confirme

### 1.1 Base et authentification

| Élément | Valeur documentée |
|---|---|
| URL de base | `https://mepaye.com/api/v1` |
| URL de sandbox distincte | Aucune. Le préfixe de la clé fixe le mode. |
| En-tête | `Authorization: Bearer <clé>` |
| Préfixes de clé | `mp_live_` (paiements réels), `mp_test_` (simulation) |
| Création de clé | Menu Développeur du tableau de bord (`/app/developpeur`). Vérification d'identité **KYC obligatoire**. |
| Portées | `payments:write` (création), `payments:read` (lecture). Une clé `payments:write` peut aussi lire. |
| Exposition | Côté serveur uniquement (« Ne l'expose jamais côté client »). |
| Limite de débit | 100 requêtes par minute et par clé, partagées sur toute l'API. |

### 1.2 Créer un paiement

`POST /api/v1/payments`

En-têtes :
- `Authorization: Bearer …`
- `Content-Type: application/json`
- `Idempotency-Key: <valeur>` : **obligatoire**. Sans lui, erreur `idempotency_key_required`. Une même clé renvoie le même paiement avec `idempotent_replay: true`. La doc décrit l'unicité comme un verrou en base sur le couple (clé API, clé d'idempotence).

Corps :

| Champ | Type | Documenté |
|---|---|---|
| `amount` | entier | En unités mineures (exemple de la doc : `5000` = 5000 XOF). Minimum 100 unités mineures (sinon `amount_too_low`). Pas de plafond. |
| `currency` | chaîne | Doit être la devise de la boutique (sinon `currency_mismatch`). Seul exemple : `"XOF"`. |
| `externalReference` | chaîne | Référence de commande du marchand, renvoyée dans le webhook. Présente dans l'exemple. La doc ne dit pas si elle est obligatoire. |
| `productName` | chaîne, optionnel | 120 caractères au plus. Affiché sur la page de paiement et le reçu. Par défaut, nom d'affichage de la clé. |
| `success_url` | URL, optionnel | http ou https, 500 caractères au plus. Si la clé déclare un site, l'URL doit être sur ce domaine ou un sous-domaine (sinon `invalid_success_url`). Si elle est absente, l'acheteur retourne sur le site de la clé, ou reste sur la page de confirmation si aucun site n'est déclaré. |
| `buyer` | objet, optionnel | `name`, `email`, `phone`, `country` (ISO-2). Pré-remplis et modifiables sur la page de paiement. |

Exemple de réponse (doc) :

```json
{
  "id": "cmqz19fk40008jr1hxlyy6065",
  "status": "pending",
  "payment_status": "pending",
  "test": false,
  "payment_url": "https://pay.mepaye.com/checkout/cmqz19fk40008jr1hxlyy6065",
  "externalReference": "CMD-2026-0142",
  "idempotent_replay": false
}
```

Le navigateur est redirigé vers `payment_url`. L'acheteur ne voit que `pay.mepaye.com`.

**Attention :** lors d'un rejeu idempotent, `status` vaut `"pending"` même si le paiement est déjà payé. Seul `payment_status`, lu via `GET`, fait foi.

### 1.3 Vérifier un paiement

`GET /api/v1/payments/{id}` (portée `payments:read`, réponse `no-store`).

Exemple de réponse (doc) :

```json
{
  "id": "cmqz19fk40008jr1hxlyy6065",
  "externalReference": "CMD-2026-0142",
  "idempotencyKey": "cmd_8f2a1c",
  "status": "PAID",
  "payment_status": "paid",
  "amount": 5000,
  "currency": "XOF",
  "test": false,
  "created_at": "2026-06-29T09:45:30.000Z",
  "paid_at": "2026-06-29T09:46:02.000Z"
}
```

- **Champ canonique : `payment_status`.** Valeurs documentées : `pending`, `paid`, `failed`, `cancelled`, `refunded`, `expired`. La doc demande de traiter toute valeur inconnue comme `pending`.
- `status` (en majuscules, ex. `"PAID"`) est un champ hérité. VirtualMail ne l'utilise pas.
- Recherche par clé d'idempotence : `GET /api/v1/payments?idempotency_key=…` renvoie 0 ou 1 résultat.
- Recherche par référence : `GET /api/v1/payments?external_reference=…` renvoie de 0 à n résultats, du plus récent au plus ancien. Cette référence n'est pas une clé unique.
- Sans aucun de ces deux paramètres : `lookup_required`. Avec les deux : `lookup_ambiguous`.

### 1.4 Webhooks

- **Configuration** dans le tableau de bord (Développeur → Webhooks, `/app/webhooks`) : URL, secret, événements. Aucun champ de requête ne permet de fixer l'URL de notification par paiement.
- **Événements** : `payment.succeeded`, `payment.failed`, en live comme en test. Le champ `test` du payload les distingue.
- **En-têtes** : `X-Mepaye-Event` (nom de l'événement), `X-Mepaye-Signature` (format `sha256=<hex>`), `X-Mepaye-Delivery` (identifiant de livraison).
- **Signature** : HMAC-SHA256 du **corps brut** de la requête, avec le secret du webhook, encodé en hexadécimal. Il faut la vérifier sur le corps brut, pas sur un JSON re-sérialisé, avec une comparaison en temps constant (l'exemple Node de la doc utilise `crypto.timingSafeEqual`).
- **Payload** (exemple de la doc) :

```json
{
  "event": "payment.succeeded",
  "data": {
    "id": "cmqz19fk40008jr1hxlyy6065",
    "externalReference": "CMD-2026-0142",
    "status": "PAID",
    "amount": 5000,
    "currency": "XOF",
    "test": false,
    "created_at": "2026-06-29T09:45:30.000Z"
  },
  "deliveredAt": "2026-06-29T09:45:31.200Z"
}
```

  Le payload ne contient pas `payment_status`, seulement le champ hérité `status`.
- **Réessais** : jusqu'à 5, avec un délai croissant (exponentiel), tant que la réponse n'est pas un 2xx. Le webhook est désactivé après 20 échecs consécutifs. La doc recommande de répondre 200 rapidement. Une même livraison peut arriver plusieurs fois.
- **Recommandation de la doc** : traiter le webhook comme un simple déclencheur, puis confirmer avec `GET /api/v1/payments/{id}` avant de livrer.

### 1.5 Mode test

- Clés `mp_test_`. La `payment_url` ouvre une page « Mode test » avec deux boutons : « Simuler un paiement réussi » et « Simuler un échec ».
- Les webhooks de test portent `test: true`.

### 1.6 Erreurs

Format : `{ "error": { "code": "…", "message": "…" } }`

| HTTP | Code |
|---|---|
| 401 | `unauthenticated` |
| 403 | `forbidden_scope`, `kyc_required`, `store_unavailable` |
| 400 | `idempotency_key_required`, `no_store`, `lookup_required`, `lookup_ambiguous`, `test_mode_not_available` (marqué historique) |
| 422 | `invalid_body`, `amount_too_low`, `currency_mismatch`, `invalid_success_url`, `invalid_order` |
| 404 | `payment_not_found` |
| 429 | `rate_limit_exceeded` |

### 1.7 Frais

La doc indique une commission Mepaye de 5 %, avec versement des fonds sur le wallet Mepaye du marchand.

---

## 2. Non documenté ou à confirmer

| # | Point | Impact sur VirtualMail | Pour confirmer |
|---|---|---|---|
| M1 | **EUR accepté ?** La devise doit être celle de la boutique, et le seul exemple est en XOF. | Bloque la création de paiements en EUR. | Vérifier la devise de la boutique dans le tableau de bord, puis créer un paiement test. |
| M2 | **Unités mineures en EUR.** « 5000 = 5000 XOF » ne tranche pas, car le XOF n'a pas de sous-unité. En EUR, `100` vaut-il 1 € ou 100 € ? Le minimum (100 unités mineures) en dépend. | Bloque. Une erreur ferait facturer 100 fois trop ou trop peu. | Créer un paiement **test** de `amount: 500`, lire le montant affiché sur la page de test, et consigner le résultat ici. |
| M3 | **Moyens de paiement.** La carte n'est pas mentionnée. Les opérateurs Mobile Money et les pays ne sont pas listés. | Ce que la page `/tarifs` peut affirmer. | Support Mepaye. D'ici là, ne rien promettre sur la carte. |
| M4 | **Pas d'URL d'annulation.** Seule `success_url` est documentée. Le retour après un échec ou un abandon n'est pas décrit. | Contenu de la page de retour. | Observer en mode test (bouton « Simuler un échec »). |
| M5 | Pas de champ `metadata` ni d'URL de notification par paiement. | Aucun : VirtualMail s'appuie sur `externalReference` et sur l'URL de webhook du tableau de bord. | — |
| M6 | **Signature sans horodatage**, donc pas de protection native contre le rejeu. | Atténué par trois mesures : dédoublonnage sur `X-Mepaye-Delivery`, vérification systématique par `GET`, activation idempotente (une transaction ne crée qu'un seul droit). | — |
| M7 | **Remboursements** : aucun endpoint, alors que le statut `refunded` existe. | La politique de remboursement sera manuelle. | Support Mepaye. |
| M8 | **Paiements récurrents ou abonnements** : rien n'est documenté. | L'offre Pro devient une période prépayée renouvelée manuellement, ou des crédits. | Support Mepaye. |
| M9 | Transitions de statut, par exemple `paid` → `refunded`. | Retrait d'un droit après remboursement. | Support Mepaye. |
| M10 | Intervalles de réessai des webhooks ; en-têtes de limite de débit sur l'API Paiement (documentés seulement pour l'API Produits). | Réglage de la réconciliation. | Observation. |
| M11 | Procédure d'obtention des clés de test (seul le préfixe est documenté). | Démarrage des tests de paiement. | Tableau de bord. |
| M12 | Délai avant qu'un paiement `pending` passe à `expired`. | Fenêtre de réconciliation (48 h proposées). | Observation ou support. |
| M13 | Durée de validité d'une `Idempotency-Key`. | Aucun : VirtualMail génère une clé unique par transaction. | — |
| M14 | Secret du webhook : généré par Mepaye ou choisi ? Format ? | Configuration de `MEPAYE_WEBHOOK_SECRET`. | Tableau de bord. |
| M15 | Adresses IP d'origine des webhooks. | Pas de liste d'IP autorisées possible : la signature reste la seule protection. | — |
| M17 | **Format de la réponse de recherche** (`?idempotency_key=`, `?external_reference=`) : aucun exemple publié (une note évoque `data[0]`). | Aucun : VirtualMail n'utilise pas la recherche. Un acheteur ne reçoit le lien de paiement qu'après enregistrement de l'`id`, et un webhook peut aussi être rapproché par `externalReference`. | Observation en mode test. |
| M16 | Incohérences de la doc : coquille « test_et_ live », exemple de signature tronqué (`sha256=2f1a…c9`). L'API Produits utilise un autre format d'erreur et d'autres statuts (`awaiting_payment`, `completed`, `failed`, `abandoned`). | Aucun : l'API Produits n'est pas utilisée. | — |

---

## 3. Utilisation prévue dans VirtualMail

1. **Création.** VirtualMail crée une `transaction` locale en `created`, avec deux identifiants : `idempotency_key` (UUID v4) et `external_reference` (`VM-<uuid>`). Puis il appelle `POST /payments` avec `Idempotency-Key` = `idempotency_key`.
2. Il enregistre l'`id` Mepaye (la transaction passe en `pending`), vérifie que l'hôte de `payment_url` est bien `pay.mepaye.com`, puis redirige. En cas d'échec de l'appel, la transaction passe en `failed` : l'acheteur n'a pas reçu de lien et ne peut donc pas avoir payé.
3. **Retour navigateur** (`success_url`) : la page n'active rien. Elle déclenche une vérification serveur par `GET /payments/{id}`.
4. **Webhook** : signature vérifiée sur le corps brut, puis dédoublonnage sur `X-Mepaye-Delivery`, puis `GET /payments/{id}`.
5. **Activation** uniquement si quatre conditions sont réunies :
   - `payment_status === "paid"` ;
   - `amount` et `currency` égaux à ceux de la transaction ;
   - `test === false` en production ;
   - `externalReference` égal à celui de la transaction.

   L'activation est idempotente : un seul droit par transaction, garanti par une contrainte d'unicité en base.
6. **Réconciliation** : `/api/cron/check-payments` relit les transactions `pending` de moins de 48 h et, une fois par jour pendant 14 jours, les transactions `paid` (détection d'un remboursement), par lots de 40 au plus pour respecter la limite de 100 requêtes par minute.
