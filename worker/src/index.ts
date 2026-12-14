/**
 * Cloudflare Email Worker de VirtualMail.
 *
 * - email : reçoit chaque message routé par la règle catch-all d'un domaine de boîtes,
 *   l'analyse (postal-mime) et transmet un JSON normalisé à l'application.
 *   N'utilise JAMAIS forward() ni reply() : aucun message sortant depuis une boîte.
 * - scheduled : déclenche le nettoyage et la réconciliation des paiements.
 */
import { handleEmail, runScheduled, type WorkerEnv } from "./handler";

export default {
  async email(message, env) {
    await handleEmail(message, env);
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<WorkerEnv>;
