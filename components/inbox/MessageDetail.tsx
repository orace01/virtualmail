"use client";

import { useState } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { formatDateTime } from "@/lib/client/api";
import { SafeHtmlFrame } from "./SafeHtmlFrame";
import type { MessageDetail as Detail } from "./types";

function SenderWarning({ warning, auth }: { warning: Detail["senderWarning"]; auth: Detail["auth"] }) {
  if (warning === "failed") {
    return (
      <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
        ⚠ L&apos;authenticité de l&apos;expéditeur a échoué (DMARC : {auth?.dmarc ?? "inconnu"}). Ce message peut être
        une usurpation : ne cliquez sur aucun lien et ne communiquez aucune information.
      </p>
    );
  }
  if (warning === "unverified") {
    return (
      <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
        L&apos;authenticité de l&apos;expéditeur n&apos;a pas pu être vérifiée. Restez prudent.
      </p>
    );
  }
  return null;
}

export function MessageDetail({ message, onClose }: { message: Detail; onClose: () => void }) {
  const [view, setView] = useState<"text" | "html">("text");
  const sender = message.from.name
    ? `${message.from.name} <${message.from.address ?? message.envelopeFrom}>`
    : (message.from.address ?? message.envelopeFrom) || "Expéditeur inconnu";

  return (
    <article className="flex flex-col gap-4" aria-labelledby="message-subject">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="message-subject" className="break-words text-lg font-semibold" tabIndex={-1}>
            {message.subject || "(sans objet)"}
          </h2>
          <p className="break-all text-sm text-muted">De : {sender}</p>
          <p className="text-sm text-muted">Reçu le {formatDateTime(message.receivedAt)}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface lg:hidden"
        >
          Retour
        </button>
      </div>

      <SenderWarning warning={message.senderWarning} auth={message.auth} />

      {message.codes.length > 0 && (
        <section aria-label="Codes détectés" className="rounded-md border border-accent/40 bg-accent/10 p-3">
          <h3 className="text-sm font-medium">Code détecté (à vérifier)</h3>
          <ul className="mt-2 flex flex-wrap gap-3">
            {message.codes.map((code) => (
              <li key={code} className="flex items-center gap-2">
                <span className="font-mono text-2xl tracking-widest">{code}</span>
                <CopyButton value={code} label="Copier le code" />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Détection automatique : vérifiez qu&apos;il correspond bien au service attendu. Ne communiquez jamais un code
            à une personne qui vous le demande.
          </p>
        </section>
      )}

      {message.links.length > 0 && (
        <section aria-label="Liens détectés" className="rounded-md border border-border p-3">
          <h3 className="text-sm font-medium">Liens détectés ({message.links.length})</h3>
          <p className="mt-1 text-xs text-muted">Vérifiez le domaine en gras avant d&apos;ouvrir un lien.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {message.links.map((link) => (
              <li key={link.url} className="flex flex-col gap-1 rounded-md bg-surface p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="break-all">{link.host}</strong>
                  {link.likelyAction && (
                    <span className="rounded bg-accent/20 px-1.5 py-0.5 text-xs">confirmation probable</span>
                  )}
                </div>
                {link.deceptiveText && (
                  <p role="alert" className="text-xs text-red-300">
                    ⚠ Le texte du lien affiche « {link.deceptiveText} » mais il mène vers « {link.host} ».
                  </p>
                )}
                <code className="break-all text-xs text-muted">{link.url}</code>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="self-start text-xs text-accent underline"
                >
                  Ouvrir dans un nouvel onglet ({link.host})
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {message.html && (
        <div role="group" aria-label="Mode d'affichage" className="flex gap-2">
          <button
            type="button"
            aria-pressed={view === "text"}
            onClick={() => setView("text")}
            className={`rounded-md px-3 py-1.5 text-sm ${view === "text" ? "bg-accent text-black" : "border border-border"}`}
          >
            Texte
          </button>
          <button
            type="button"
            aria-pressed={view === "html"}
            onClick={() => setView("html")}
            className={`rounded-md px-3 py-1.5 text-sm ${view === "html" ? "bg-accent text-black" : "border border-border"}`}
          >
            Mise en forme (images distantes bloquées)
          </button>
        </div>
      )}

      {view === "html" && message.html ? (
        <SafeHtmlFrame html={message.html} title={`Contenu du message : ${message.subject ?? "sans objet"}`} />
      ) : (
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface p-3 font-sans text-sm">
          {message.text || "(message vide)"}
        </pre>
      )}

      {message.truncated && <p className="text-xs text-muted">Ce message était trop long : il a été tronqué.</p>}

      {message.attachments.length > 0 && (
        <section aria-label="Pièces jointes" className="text-sm">
          <h3 className="font-medium">Pièces jointes (non conservées)</h3>
          <ul className="mt-1 list-disc pl-5 text-muted">
            {message.attachments.map((a, i) => (
              <li key={i}>
                {a.filename ?? "sans nom"} — {a.mimeType}, {Math.ceil(a.size / 1024)} Ko
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
