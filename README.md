# VirtualMail

Application web francophone de boîtes de réception temporaires et d'alias e-mail, avec une API pour développeurs.
Nom et domaine définitifs **non arrêtés** : ils se règlent avec `APP_NAME` et `APP_URL`, et les domaines des boîtes sont en base.

> État : fonctionnel en local (parcours gratuit, comptes, paiements en mode test simulé, API, pages). **Rien n'est déployé.**
> Mise en ligne : [docs/lancement.md](docs/lancement.md) · Architecture : [docs/architecture.md](docs/architecture.md) · Mepaye : [docs/mepaye-api.md](docs/mepaye-api.md) · Worker : [worker/README.md](worker/README.md)

## Prérequis

- Node.js 22 ou plus (développé avec 24)
- pnpm 12
- Docker (avec Compose v2), pour PostgreSQL en local

## Démarrer en local

```bash
pnpm install          # dépendances
pnpm setup:env        # crée/complète .env.local (n'écrase rien, n'affiche aucune valeur)
pnpm db:up            # PostgreSQL 17 sur 127.0.0.1:54329 (conteneur virtualmail-db)
pnpm db:migrate       # applique les migrations de drizzle/
pnpm db:seed          # produits (sans prix, désactivés) + domaines de dev *.test
pnpm dev              # http://localhost:3000
```

Pour les clés des prestataires (`MEPAYE_API_KEY`, `RESEND_API_KEY`…), remplis-les **toi-même** dans `.env.local`.
Ne les colle jamais dans un chat, un ticket ou un commit.

## Essayer le parcours

1. Ouvrir <http://localhost:3000>, générer une adresse.
2. En bas de la boîte, utiliser les boutons « Développement uniquement » pour recevoir un e-mail simulé, ou :
   ```bash
   pnpm simulate:email <adresse>    # passe par le vrai webhook entrant
   ```
3. Connexion (`/connexion`) : sans Resend, le lien s'affiche dans la console de `pnpm dev`.
4. API : la création de clé exige une offre Pro active, donc un paiement test (voir `docs/lancement.md`, étape 6).

## Exploitation

```bash
pnpm admin                       # aide : signalements, suspensions, domaines
pnpm price:set <code> <unités> --unites-confirmees
```

## Vérifications

```bash
pnpm test               # tous les tests (la base doit tourner : pnpm db:up)
pnpm test:unit          # sans base de données
pnpm test:integration   # sur la base virtualmail_test, recréée à chaque lancement
pnpm typecheck
pnpm lint
pnpm check              # typecheck + lint + tests
pnpm test:e2e           # build + Google Chrome (base locale migrée et amorcée)
pnpm build              # build de production
```

Les tests d'intégration **vident** la base cible : un garde-fou refuse toute base dont le nom ne se termine pas par `_test`.
Pour utiliser une autre base de test : `TEST_DATABASE_URL=postgres://…/autre_test pnpm test`.

## Modifier le schéma

1. Modifier `lib/db/schema.ts`.
2. `pnpm db:generate --name description_courte`.
3. **Relire** le SQL généré dans `drizzle/`.
4. `pnpm db:migrate`, puis `pnpm test`.

## Organisation

Voir [docs/architecture.md](docs/architecture.md) : schéma, dossiers, choix de sécurité et limites connues.

## Règles de sécurité du dépôt

- Seul `.env.example` (sans valeurs) est suivi. Tous les autres `.env*` sont ignorés, ainsi que les clés et certificats.
- Aucune variable secrète ne doit commencer par `NEXT_PUBLIC_` : l'application refuse de démarrer si c'est le cas.
- Les messages d'erreur de configuration citent le nom de la variable, jamais sa valeur.

## Documentation

- [docs/mepaye-api.md](docs/mepaye-api.md) : ce que la documentation officielle de Mepaye confirme, et les points à confirmer.
- [docs/cloudflare-email-worker.md](docs/cloudflare-email-worker.md) : faits Cloudflare et contrat Worker → application.
