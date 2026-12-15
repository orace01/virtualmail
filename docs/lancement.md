# Mise en ligne de VirtualMail

Liste **ordonnée**. Rien de tout cela n'a encore été fait : aucun déploiement, aucun DNS modifié, aucun paiement.
Ne colle jamais une clé ou un secret dans un chat, un ticket ou un commit : saisis-les directement dans le tableau de bord concerné.

## 0. Décisions à prendre avant tout

| Décision | Remarque |
|---|---|
| Nom et domaine du site | `virtualmail.com` et `virtuelmail.com` sont déjà enregistrés par des tiers. L'adresse `contact@virtualmail.com` ne peut donc pas être utilisée. |
| Domaines des boîtes | Au moins un domaine **apex**, **distinct du domaine du site** (un domaine de boîtes peut finir sur des listes de blocage). |
| Prix, devise, limites des offres | Les limites sont dans `lib/config/plans.ts` : ce sont des propositions à valider. Aucun prix n'est fixé. |
| Entité qui vend | Nécessaire pour Mepaye (KYC), les mentions légales et la TVA. |
| Absence de remboursement | À faire valider : la garantie légale de conformité ne peut pas être exclue. |

## 1. Juridique et données personnelles

1. Compléter les « [À COMPLÉTER] » de `/conditions`, `/confidentialite`, `/mentions-legales` et faire **valider par un juriste**. Aucune conformité RGPD n'est affirmée à ce stade.
2. Points à trancher avec le juriste : bases légales, durées de conservation (achats, empreintes d'adresses, comptes inactifs), sous-traitants et transferts hors UE, renonciation au droit de rétractation, médiateur de la consommation, obligations propres à un service de réception d'e-mails.
3. Après validation : retirer la ligne `robots: { index: false }` des trois pages et les ajouter à `app/sitemap.ts`.

## 2. Base de données

1. Créer une base PostgreSQL managée (par exemple Neon) en région européenne. Utiliser la chaîne de connexion **poolée**.
2. Depuis ton poste, sans laisser la valeur dans l'historique du terminal :
   ```bash
   read -rs DATABASE_URL && export DATABASE_URL
   pnpm db:migrate
   pnpm db:seed          # crée les offres, sans prix et désactivées
   unset DATABASE_URL
   ```
3. Activer les sauvegardes, puis **tester une restauration**.

## 3. Hébergement (Vercel)

1. L'offre Hobby de Vercel est réservée à un usage non commercial (à vérifier dans ses conditions) : prévoir l'offre Pro pour vendre.
2. Importer le projet. La région des fonctions est fixée à `fra1` par `vercel.json`.
3. Variables d'environnement (environnement *Production*) :

| Variable | Valeur |
|---|---|
| `APP_NAME`, `APP_URL` | nom et URL https publique |
| `DATABASE_URL` | chaîne poolée (secret) |
| `HASH_SECRET`, `INBOUND_WEBHOOK_SECRET`, `CRON_SECRET` | trois valeurs différentes, `openssl rand -hex 32` (secrets) |
| `MEPAYE_API_KEY`, `MEPAYE_WEBHOOK_SECRET` | voir étape 6 (secrets). Une clé `mp_test_` est refusée en production. |
| `RESEND_API_KEY`, `MAIL_FROM` | voir étape 5 |
| `CONTACT_EMAIL` | adresse réellement relevée |

4. Les pages statiques lisent `APP_NAME`, `APP_URL` et `CONTACT_EMAIL` **au build** : redéployer après tout changement.
5. Aperçus (*Preview*) : utiliser une autre base et d'autres secrets que la production.

## 4. DNS

Règle : **relever l'existant avant toute modification** et remplir ce tableau pour chaque enregistrement. Ne pas toucher aux MX d'un domaine qui reçoit déjà ton courrier.

| Domaine | Type | Valeur actuelle | Valeur proposée | Impact attendu | Retour arrière |
|---|---|---|---|---|---|
| site | A / CNAME | à relever | valeurs affichées par Vercel | le site répond sur ce domaine | restaurer la valeur actuelle |
| boîtes | MX | à relever | valeurs affichées par Cloudflare Email Routing | **tout** le courrier du domaine arrive chez Cloudflare | restaurer les MX relevés |
| boîtes | TXT (SPF, DKIM) | à relever | valeurs affichées par Cloudflare | authentification du domaine | restaurer |
| envoi | TXT / MX / CNAME | à relever | valeurs affichées par Resend | autorise l'envoi des e-mails de connexion | supprimer les ajouts |
| envoi | TXT `_dmarc` | à relever | commencer par `v=DMARC1; p=none; rua=mailto:…` puis durcir | rapports, puis protection contre l'usurpation | restaurer |

Commande de relevé : `dig +short <domaine> MX` (puis `A`, `TXT`, `NS`, et `TXT _dmarc.<domaine>`).

## 5. E-mails transactionnels (Resend)

1. Vérifier le domaine d'envoi dans Resend (enregistrements DNS ci-dessus).
2. Définir `RESEND_API_KEY` et `MAIL_FROM` (`Nom <adresse@domaine-vérifié>`).
3. Tester une connexion par lien sur le site en ligne. Sans Resend, la connexion par e-mail ne fonctionne pas en production.

## 6. Paiements (Mepaye) — en mode test d'abord

1. Créer la boutique et terminer la vérification d'identité (KYC).
2. Vérifier la **devise de la boutique** (point M1 de `docs/mepaye-api.md`) et créer une clé `mp_test_` avec les portées `payments:write` et `payments:read`.
3. **Vérifier l'unité des montants en EUR (M2)** avec un paiement test de `500` :
   ```bash
   read -rs MEPAYE_API_KEY   # coller une clé mp_test_, rien ne s'affiche
   curl -sS https://mepaye.com/api/v1/payments \
     -H "Authorization: Bearer $MEPAYE_API_KEY" -H "Idempotency-Key: verif-unites-1" \
     -H "Content-Type: application/json" \
     -d '{"amount":500,"currency":"EUR","externalReference":"VERIF-1","productName":"Vérification des unités"}'
   unset MEPAYE_API_KEY
   ```
   Ouvrir `payment_url` et lire le montant : **5,00 €** ou **500 €** ? Le consigner dans `docs/mepaye-api.md`. Si ce n'est pas 5,00 €, **ne pas vendre** : le code de formatage et les prix doivent être adaptés.
4. Déclarer sur la clé le domaine du site (les URL de retour doivent être dessus).
5. Créer le webhook : `https://<site>/api/webhooks/mepaye`, événements `payment.succeeded` et `payment.failed`. Copier son secret dans `MEPAYE_WEBHOOK_SECRET`.
6. Sur un déploiement d'essai (pas en production), avec la clé test :
   ```bash
   pnpm price:set pass_24h <unités> --unites-confirmees   # DATABASE_URL de l'essai
   ```
   Puis vérifier : succès simulé (offre activée), échec simulé (rien), webhook reçu, page de retour après échec (point M4).
7. Seulement ensuite : clé `mp_live_` dans Vercel Production, webhook de production, prix en base de production.
8. La commission Mepaye annoncée est de 5 % : en tenir compte dans les prix.

## 7. Réception des e-mails (Cloudflare)

Suivre `worker/README.md`. En résumé : domaine de boîtes sur Cloudflare, `APP_URL` dans `worker/wrangler.jsonc`, secrets identiques à ceux de Vercel, déploiement, règle catch-all vers le Worker, puis :

```bash
pnpm admin add-domain <domaine>              # public
pnpm admin add-domain <autre> --private      # réservé aux offres payantes
```

Envoyer un vrai e-mail vers une adresse créée sur le site et vérifier qu'il s'affiche. Tester aussi une adresse inexistante (rejet attendu). Lever les points C1 à C5 de `docs/cloudflare-email-worker.md`.

Le Worker lance aussi, toutes les 5 minutes, le nettoyage et la vérification des paiements. **Sans lui, les données expirées ne sont pas supprimées.**

## 8. Surveillance et exploitation

1. Alertes sur les erreurs 5xx (Vercel), les erreurs du Worker et la désactivation du webhook Mepaye (après 20 échecs).
2. Chercher régulièrement dans les journaux : `payment_mismatch`, `cron_`, `email_send_failed`, `config_error`.
3. Vérifier que le nettoyage tourne (`cron_cleanup`) et régler la rétention des journaux chez chaque prestataire.
4. Consulter les signalements : `pnpm admin reports`. Suspendre : `pnpm admin suspend-inbox|suspend-user|disable-domain`.
5. Décider qui traite les abus, sous quel délai, et comment répondre aux autorités.

## 9. Avant d'ouvrir au public

- [ ] `pnpm check` et `pnpm test:e2e` passent.
- [ ] Parcours gratuit, connexion, achat test et API essayés sur le déploiement.
- [ ] En-têtes vérifiés sur le domaine public ; `/api/dev/simulate` répond 404.
- [ ] Textes juridiques validés ; adresse de contact relevée.
- [ ] Sauvegarde restaurée au moins une fois.
- [ ] Charge et limites de débit revues (les valeurs actuelles sont des propositions).
