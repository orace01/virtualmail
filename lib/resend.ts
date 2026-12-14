import "server-only";
import { Resend } from "resend";
import { EnvError, getEnv } from "@/lib/config/env";
import { logEvent } from "@/lib/log";

/**
 * E-mails transactionnels (connexion, récupération d'achat).
 * - Production : Resend obligatoire (RESEND_API_KEY + MAIL_FROM d'un domaine VÉRIFIÉ), sinon erreur 503.
 * - Développement sans Resend : le message est affiché dans la console du serveur (local uniquement).
 * - Tests : messages conservés en mémoire (`testOutbox`).
 * Jamais de destinataire, de lien ni de contenu dans les journaux de production.
 */
export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Évite un double envoi si la même opération est rejouée. */
  idempotencyKey?: string;
}

export const testOutbox: TransactionalEmail[] = [];

let client: Resend | null = null;

export async function sendTransactionalEmail(email: TransactionalEmail): Promise<void> {
  const env = getEnv();

  if (env.NODE_ENV === "test") {
    testOutbox.push(email);
    return;
  }

  if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
    if (env.NODE_ENV === "development") {
      console.info(`\n[DEV] E-mail non envoyé (Resend non configuré)\nObjet : ${email.subject}\n${email.text}\n`);
      return;
    }
    throw new EnvError("Variable d'environnement manquante : RESEND_API_KEY ou MAIL_FROM");
  }

  client ??= new Resend(env.RESEND_API_KEY);
  const { error } = await client.emails.send(
    { from: env.MAIL_FROM, to: email.to, subject: email.subject, text: email.text, html: email.html },
    email.idempotencyKey ? { idempotencyKey: email.idempotencyKey } : undefined,
  );
  if (error) {
    logEvent("error", "email_send_failed", { provider: "resend", reason: error.name, status: error.statusCode ?? null });
    throw new Error("Envoi de l'e-mail impossible");
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Mise en page minimale et sobre, commune aux e-mails transactionnels. */
export function renderEmail(opts: { siteName: string; title: string; paragraphs: string[]; action: { label: string; url: string }; footer: string }) {
  const text = [opts.title, "", ...opts.paragraphs, "", `${opts.action.label} : ${opts.action.url}`, "", opts.footer].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="font-family:Arial,sans-serif;color:#111;max-width:560px;margin:auto;padding:24px">
<h1 style="font-size:20px">${escapeHtml(opts.title)}</h1>
${opts.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
<p><a href="${escapeHtml(opts.action.url)}" style="display:inline-block;background:#1a4fd6;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${escapeHtml(opts.action.label)}</a></p>
<p style="font-size:12px;color:#555">Lien : ${escapeHtml(opts.action.url)}</p>
<p style="font-size:12px;color:#555">${escapeHtml(opts.footer)}</p>
<p style="font-size:12px;color:#555">${escapeHtml(opts.siteName)}</p>
</body></html>`;
  return { text, html };
}
