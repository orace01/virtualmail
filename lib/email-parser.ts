/**
 * Analyse prudente du contenu des e-mails reçus.
 *
 * - `sanitizeEmailHtml` : HTML réduit à une liste blanche stricte. Aucun script, formulaire,
 *   iframe, style externe ni image distante. Les liens perdent leur `href` (non cliquables
 *   dans l'aperçu) et affichent leur domaine réel ; ils sont proposés à part, vérifiés.
 *   Le résultat est en plus affiché dans une iframe `sandbox` avec une CSP restrictive.
 * - `extractCodes` : codes de 4 à 8 chiffres présentés comme « à vérifier », jamais utilisés
 *   pour s'authentifier où que ce soit.
 * - `extractLinks` : liens http(s) avec domaine réel (punycode) et détection des textes trompeurs.
 */
import sanitizeHtml from "sanitize-html";

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

/** Valeur CSS acceptée : pas d'url(), d'expression(), de javascript:, d'@import ni d'échappement. */
const SAFE_CSS_VALUE = /^(?!.*(?:url\s*\(|expression|javascript:|@import|\\|behavior|-moz-binding))[#\w\s.,%()'"+!/-]{0,200}$/i;

const STYLE_PROPERTIES = [
  "color", "background-color", "font-family", "font-size", "font-weight", "font-style",
  "text-align", "text-decoration", "text-transform", "line-height", "letter-spacing",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-color",
  "border-width", "border-style", "border-radius", "border-collapse", "border-spacing",
  "width", "max-width", "min-width", "height", "max-height", "min-height",
  "display", "vertical-align", "white-space", "word-break", "table-layout", "list-style-type",
];

const ALLOWED_STYLES = {
  "*": Object.fromEntries(STYLE_PROPERTIES.map((p) => [p, [SAFE_CSS_VALUE]])),
};

const SAFE_DATA_IMAGE = /^data:image\/(png|gif|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i;

export interface SanitizedHtml {
  html: string;
  blockedImages: number;
}

function hostOf(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol === "mailto:") return "mailto";
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname;
  } catch {
    return null;
  }
}

export function sanitizeEmailHtml(input: string): SanitizedHtml {
  let blockedImages = 0;
  const html = sanitizeHtml(input, {
    allowedTags: [
      "a", "abbr", "b", "blockquote", "br", "caption", "center", "code", "col", "colgroup",
      "dd", "div", "dl", "dt", "em", "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i",
      "img", "li", "ol", "p", "pre", "s", "small", "span", "strong", "sub", "sup", "table",
      "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
    ],
    allowedAttributes: {
      "*": ["style", "align", "valign", "width", "height", "dir", "title", "bgcolor"],
      a: ["data-host", "title"],
      img: ["src", "alt", "width", "height"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan", "scope"],
      table: ["border", "cellpadding", "cellspacing"],
      font: ["face", "size", "color"],
    },
    allowedSchemes: [],
    allowedSchemesByTag: { img: ["data"] },
    allowProtocolRelative: false,
    allowedStyles: ALLOWED_STYLES,
    disallowedTagsMode: "discard",
    nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head", "template"],
    transformTags: {
      a: (_tagName, attribs) => {
        const host = attribs.href ? hostOf(attribs.href) : null;
        const next: Record<string, string> = {};
        if (host) next["data-host"] = host;
        if (attribs.title) next.title = attribs.title;
        return { tagName: "a", attribs: next };
      },
      img: (_tagName, attribs) => {
        const src = attribs.src ?? "";
        if (SAFE_DATA_IMAGE.test(src)) return { tagName: "img", attribs };
        blockedImages += 1;
        const { src: _removed, ...rest } = attribs;
        void _removed;
        return { tagName: "img", attribs: { ...rest, alt: rest.alt ? `[image bloquée] ${rest.alt}` : "[image bloquée]" } };
      },
    },
  });
  return { html, blockedImages };
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&nbsp;": " " };

/** Texte brut à partir de HTML (pour l'affichage texte et la détection de codes). */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|tr|li|h[1-6]|table|blockquote|pre)\s*>/gi, "\n")
    .replace(/<\/\s*(td|th)\s*>/gi, " ");
  const stripped = sanitizeHtml(withBreaks, {
    allowedTags: [],
    allowedAttributes: {},
    nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head", "template"],
  });
  return stripped
    .replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Liens
// ---------------------------------------------------------------------------

export interface ExtractedLink {
  url: string;
  host: string;
  /** Probable lien de confirmation, de vérification ou de réinitialisation. */
  likelyAction: boolean;
  /** Le texte affiché ressemble à une adresse web d'un AUTRE domaine que la destination réelle. */
  deceptiveText: string | null;
}

const ACTION_HINT = /verif|confirm|activ|valid|reset|password|passwd|token|login|signin|sign-in|magic|auth|unsubscribe|desinscri|désinscri/i;
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`{}|\\^[\]]+/gi;
const DOMAIN_LIKE = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#].*)?$/i;
const MAX_LINKS = 50;

function normalizeLink(raw: string): URL | null {
  const trimmed = raw.trim().replace(/[.,;:!?)\]]+$/, "");
  if (trimmed.length > 2048) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null; // https://banque.fr@pirate.example : refusé
    return url;
  } catch {
    return null;
  }
}

function displayedHost(text: string): string | null {
  const match = text.trim().match(DOMAIN_LIKE);
  if (!match) return null;
  try {
    return new URL(`http://${match[1]}`).hostname;
  } catch {
    return null;
  }
}

function sameSite(a: string, b: string): boolean {
  const strip = (h: string) => h.replace(/^www\./, "");
  const x = strip(a);
  const y = strip(b);
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

export function extractLinks(text: string | null, html: string | null): ExtractedLink[] {
  const found = new Map<string, ExtractedLink>();

  const add = (raw: string, anchorText: string | null) => {
    if (found.size >= MAX_LINKS) return;
    const url = normalizeLink(raw);
    if (!url) return;
    const key = url.toString();
    const shown = anchorText ? displayedHost(anchorText) : null;
    const deceptive = shown && !sameSite(shown, url.hostname) ? shown : null;
    const existing = found.get(key);
    if (existing) {
      if (deceptive && !existing.deceptiveText) existing.deceptiveText = deceptive;
      return;
    }
    found.set(key, {
      url: key,
      host: url.hostname,
      likelyAction: ACTION_HINT.test(url.pathname + url.search),
      deceptiveText: deceptive,
    });
  };

  if (html) {
    // Passe dédiée : seules les balises <a href> sont conservées pour lire href + texte.
    sanitizeHtml(html, {
      allowedTags: ["a"],
      allowedAttributes: { a: ["href"] },
      allowedSchemes: ["http", "https"],
      nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head", "template"],
      exclusiveFilter: (frame) => {
        if (frame.tag === "a" && frame.attribs.href) add(frame.attribs.href, frame.text ?? null);
        return false;
      },
    });
  }
  if (text) {
    for (const match of text.slice(0, 200_000).matchAll(URL_IN_TEXT)) add(match[0], null);
  }
  return [...found.values()];
}

// ---------------------------------------------------------------------------
// Codes de vérification
// ---------------------------------------------------------------------------

const CODE_KEYWORD =
  /\b(code|codes|otp|pin|passcode|one[- ]time|usage unique|v[ée]rification|verification|verify|v[ée]rifier|confirmation|confirmer|confirm|s[ée]curit[ée]|security|authentification|authentication|connexion|login|sign[- ]?in|validation|valider|activation|activer|2fa|mfa)\b/i;
const NEGATIVE_CONTEXT =
  /(n°|no\.|#|commande|order|facture|invoice|r[ée]f[ée]rence|\bref\b|r[ée]f\.|ticket|colis|suivi|tracking|montant|total|prix|price|t[ée]l[ée]phone|\bt[ée]l\b|phone|siret|siren|iban|postal|zip|\bcp\b|bo[iî]te postale|client|account number|num[ée]ro de compte)\s*[:\s]*$/i;
const MONTHS =
  /(janv|f[ée]vr|mars|avr|mai|juin|juil|ao[uû]t|sept|oct|nov|d[ée]c|jan|feb|mar|apr|may|jun|jul|aug|sep|dec)[a-zé.]*\s*$/i;
const CANDIDATE =
  /(?<![\w/.,:+#°-])(\d{3}[ -]\d{3}|\d{4,8})(?![\w/%€$-]|[.,]\d|\s?(?:€|eur\b|euros?\b|xof\b|fcfa\b|f\s?cfa|\$|%|usd\b))/gi;

export interface DetectedCode {
  code: string;
  score: number;
}

/**
 * Codes probables (4 à 8 chiffres, ou 3+3 séparés). Exige un contexte explicite
 * (« code », « vérification »…) et écarte montants, dates, numéros de commande ou de téléphone.
 */
export function detectCodes(text: string | null, subject: string | null = null): DetectedCode[] {
  if (!text) return [];
  const body = text.slice(0, 20_000);
  const subjectHasKeyword = subject ? CODE_KEYWORD.test(subject) : false;
  const scores = new Map<string, { score: number; index: number }>();

  for (const match of body.matchAll(CANDIDATE)) {
    const raw = match[1];
    const index = match.index ?? 0;
    const code = raw.replace(/[ -]/g, "");
    if (code.length < 4 || code.length > 8) continue;

    const before = body.slice(Math.max(0, index - 60), index);
    const after = body.slice(index + raw.length, index + raw.length + 30);
    const lineStart = body.lastIndexOf("\n", index - 1) + 1;
    const lineEndRaw = body.indexOf("\n", index + raw.length);
    const line = body.slice(lineStart, lineEndRaw === -1 ? body.length : lineEndRaw).trim();

    let score = 0;
    if (CODE_KEYWORD.test(before) || CODE_KEYWORD.test(after)) score += 3;
    if (subjectHasKeyword) score += 1;
    if (line === raw) score += 2;
    if (code.length === 6) score += 1;
    if (NEGATIVE_CONTEXT.test(before.slice(-25))) score -= 5;
    if (/^(19|20)\d\d$/.test(code)) {
      score -= 2;
      if (MONTHS.test(before.slice(-15)) || /(©|copyright|\(c\))\s*$/i.test(before)) score -= 5;
    }

    if (score >= 3) {
      const previous = scores.get(code);
      if (!previous || score > previous.score) scores.set(code, { score, index: previous?.index ?? index });
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[1].index - b[1].index)
    .slice(0, 3)
    .map(([code, { score }]) => ({ code, score }));
}

export function extractCodes(text: string | null, subject: string | null = null): string[] {
  return detectCodes(text, subject).map((c) => c.code);
}
