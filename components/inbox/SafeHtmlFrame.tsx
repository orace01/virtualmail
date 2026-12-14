/**
 * Affiche un HTML d'e-mail DÉJÀ nettoyé côté serveur, dans une iframe totalement isolée :
 * - `sandbox=""` : ni script, ni formulaire, ni popup, ni navigation du parent, origine opaque ;
 * - CSP interne : aucune ressource externe (images distantes, polices, CSS) ;
 * - pas de Referer.
 * Les liens n'ont plus de href (nettoyage) : ils affichent leur domaine réel et s'ouvrent depuis
 * la liste « Liens détectés », jamais depuis l'aperçu.
 */
const FRAME_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src 'none'; form-action 'none'; base-uri 'none'";

const FRAME_STYLE = [
  "html,body{margin:0;background:#fff;color:#111}",
  "body{padding:16px;font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow-wrap:anywhere}",
  "img{max-width:100%;height:auto}",
  "table{max-width:100%}",
  "a{color:#1a4fd6;text-decoration:underline dotted;cursor:default}",
  'a[data-host]::after{content:" [" attr(data-host) "]";color:#555;font-size:.85em}',
].join("");

export function SafeHtmlFrame({ html, title }: { html: string; title: string }) {
  const srcDoc =
    `<!doctype html><html lang="fr"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">` +
    `<meta name="referrer" content="no-referrer"><style>${FRAME_STYLE}</style></head>` +
    `<body>${html}</body></html>`;
  return (
    <iframe
      title={title}
      sandbox=""
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      loading="lazy"
      className="h-[60vh] w-full rounded-md border border-border bg-white"
    />
  );
}
