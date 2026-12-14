# Cloudflare Email Worker

Ce Worker reçoit les e-mails des **domaines de boîtes** grâce à la règle catch-all d'Email Routing. Il les analyse avec `postal-mime`, puis transmet un JSON normalisé à `POST {APP_URL}/api/webhooks/inbound`. Le format de ce JSON est le contrat v1, décrit dans [docs/cloudflare-email-worker.md](../docs/cloudflare-email-worker.md).

Le Worker n'utilise jamais `forward()` ni `reply()` : il est impossible d'envoyer un message depuis une boîte.

Toutes les 5 minutes, il appelle aussi `/api/cron/cleanup` et `/api/cron/check-payments`.

## Vérifier sans déployer

```bash
pnpm --filter virtualmail-email-worker typecheck
pnpm --filter virtualmail-email-worker build:check   # bundle local, aucun envoi
pnpm vitest run worker/test                         # tests, dont le contrat avec l'application
```

## Déployer (à faire par le propriétaire du compte Cloudflare)

1. Le domaine de boîtes doit être un **domaine apex** géré par Cloudflare. Le catch-all ne couvre pas les sous-domaines.
2. Dans `wrangler.jsonc`, remplacez `APP_URL` par l'URL https publique de l'application.
3. Connectez-vous et définissez les secrets. Ils doivent être identiques aux variables Vercel du même nom. Ne les collez jamais ailleurs.
   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put INBOUND_WEBHOOK_SECRET
   npx wrangler secret put CRON_SECRET
   ```
4. Déployez : `pnpm --filter virtualmail-email-worker deploy`.
5. Dans le tableau de bord Cloudflare, ouvrez **Email Routing** pour le domaine, puis **Routing rules**. Activez la règle **Catch-all**, avec l'action « Send to a Worker » vers `virtualmail-email-worker`.
   Avant d'activer Email Routing, notez les enregistrements MX, SPF et TXT existants : ce sont eux qu'il faudra rétablir pour revenir en arrière.
6. Ajoutez le domaine dans la table `domains` de l'application, avec `is_active = true`, puis envoyez un e-mail de test.

## Réaction aux réponses de l'application

| Réponse | Action |
|---|---|
| 2xx | rien (message stocké ou doublon) |
| 404, 429, 400, 413, 415, 422 | `setReject` : rejet SMTP permanent |
| 401, 403, 5xx, délai dépassé | exception : erreur SMTP temporaire, l'expéditeur réessaie |
| message plus gros que `MAX_MESSAGE_BYTES` | `setReject` avant toute analyse |
