# VirtualMail

Application web francophone de boîtes de réception temporaires et d'alias e-mail, avec une API pour développeurs.
Nom et domaine définitifs **non arrêtés** : ils se règlent avec `APP_NAME` et `APP_URL`, et les domaines des boîtes sont en base.

> État : **étape 1/8 (socle)**. Pas encore de parcours utilisateur.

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

## Vérifications

```bash
pnpm test               # tous les tests (la base doit tourner : pnpm db:up)
pnpm test:unit          # sans base de données
pnpm test:integration   # sur la base virtualmail_test, recréée à chaque lancement
pnpm typecheck
pnpm lint
pnpm check              # typecheck + lint + tests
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

```
app/            pages et routes (App Router)
lib/config/     env.ts (variables validées, serveur uniquement), plans.ts (quotas), site.ts
lib/db/         schema.ts (tables, contraintes, index), client.ts
drizzle/        migrations SQL versionnées
scripts/        setup-dev-env.mjs, seed.ts
tests/          unit/, integration/, setup/
docs/           références Mepaye et Cloudflare Email Worker
```

## Règles de sécurité du dépôt

- Seul `.env.example` (sans valeurs) est suivi. Tous les autres `.env*` sont ignorés, ainsi que les clés et certificats.
- Aucune variable secrète ne doit commencer par `NEXT_PUBLIC_` : l'application refuse de démarrer si c'est le cas.
- Les messages d'erreur de configuration citent le nom de la variable, jamais sa valeur.

## Documentation

- [docs/mepaye-api.md](docs/mepaye-api.md) : ce que la documentation officielle de Mepaye confirme, et les points à confirmer.
- [docs/cloudflare-email-worker.md](docs/cloudflare-email-worker.md) : faits Cloudflare et contrat Worker → application.
