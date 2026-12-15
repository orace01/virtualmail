// Environnement des tests. Valeurs FACTICES : aucune n'est un vrai secret.
// Partagé entre vitest.config.mts (workers) et le globalSetup (processus principal).
export const testEnv = /** @type {const} */ ({
  NODE_ENV: "test",
  APP_NAME: "VirtualMail",
  APP_URL: "http://localhost:3000",
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? "postgres://virtualmail:virtualmail_dev@127.0.0.1:54329/virtualmail_test",
  HASH_SECRET: "test-hash-secret-000000000000000000000000",
  INBOUND_WEBHOOK_SECRET: "test-inbound-secret-0000000000000000000000",
  CRON_SECRET: "test-cron-secret-000000000000000000000000",
  MEPAYE_API_KEY: "",
  MEPAYE_WEBHOOK_SECRET: "test-mepaye-webhook-secret",
  RESEND_API_KEY: "",
  MAIL_FROM: "",
});
