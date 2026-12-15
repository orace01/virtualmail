# Architecture

```
Expéditeur ──SMTP──▶ Cloudflare Email Routing ──▶ Email Worker (worker/)
                                                     │ POST /api/webhooks/inbound (secret partagé)
                                                     │ toutes les 5 min : /api/cron/* (Bearer)
Navigateur ──HTTPS──▶ Next.js 16 sur Vercel ◀────────┘
Programme  ──x-api-key──▶ /api/v1
                           │
                           ├──▶ PostgreSQL (Drizzle)
                           ├──▶ Mepaye (paiement et webhook signé)
                           └──▶ Resend (lien de connexion, achat, rappel)
```

## Dossiers

| Dossier | Contenu |
|---|---|
| `app/` | pages et routes HTTP |
| `components/` | interface |
| `lib/domain/` | règles métier (boîtes, messages, paiements, droits, abus, exploitation) |
| `lib/auth/` | sessions, lien de connexion, clés API |
| `lib/security/` | comparaison à temps constant, limites de débit, contrôle d'origine, lecture bornée |
| `lib/config/` | environnement, limites des offres |
| `worker/` | Cloudflare Email Worker |
| `scripts/` | amorçage, prix, administration, simulateur |
| `drizzle/` | migrations |

## Choix de sécurité

- **Propriété** : chaque lecture vérifie que la boîte appartient à la session ou au compte ; « inexistante » et « pas à vous » répondent pareil.
- **Jetons** (session, connexion, clé API) : aléatoires, stockés hachés.
- **HTML des e-mails** : assaini à la réception (liste autorisée, liens neutralisés, images distantes bloquées), puis affiché dans un `iframe sandbox=""` avec sa propre CSP.
- **Paiements** : activation uniquement après `GET` chez Mepaye avec statut, montant, devise, référence et mode concordants ; un droit au plus par transaction.
- **CSRF** : contrôle de l'en-tête `Origin` sur toutes les mutations par cookie.
- **Journaux** : champs sensibles masqués ; jamais de contenu d'e-mail.
- **Simulateur** : fichier `*.dev.ts`, qui n'est pas une route dans un build de production, et vérification de `NODE_ENV`.

## Limites connues

- La CSP autorise les scripts en ligne (`'unsafe-inline'`) : un nonce est incompatible avec le prérendu partiel utilisé ici.
- L'IP du client vient de `x-real-ip` / `x-forwarded-for`, fiables derrière Vercel. Sur un autre hébergeur, vérifier que le proxy les écrase.
- La limitation de débit est à fenêtre fixe et stockée dans PostgreSQL : suffisante au démarrage, pas contre un déni de service (prévoir le pare-feu de l'hébergeur).
- Pas d'interface d'administration : tout passe par `pnpm admin`.
- Les e-mails d'achat ou de rappel qui échouent ne sont pas mis en file : le rappel est retenté, l'e-mail d'achat non.
