import { describe, expect, it } from "vitest";
import { extractCodes, extractLinks, htmlToText, sanitizeEmailHtml } from "@/lib/email-parser";

describe("extractCodes", () => {
  it("détecte un code annoncé par un mot-clé", () => {
    expect(extractCodes("Votre code de vérification est : 482913")).toEqual(["482913"]);
    expect(extractCodes("Your verification code is 7391")).toEqual(["7391"]);
    expect(extractCodes("Code OTP : 12345678. Il expire dans 10 minutes.")).toEqual(["12345678"]);
  });

  it("détecte un code seul sur sa ligne quand l'objet l'annonce", () => {
    expect(extractCodes("Bonjour,\n\n558201\n\nÀ bientôt", "Confirmez votre connexion")).toEqual(["558201"]);
  });

  it("normalise le format 3+3 chiffres", () => {
    expect(extractCodes("Code de sécurité : 123 456")).toEqual(["123456"]);
    expect(extractCodes("Code de sécurité : 123-456")).toEqual(["123456"]);
  });

  it("ignore les nombres sans contexte de code", () => {
    expect(extractCodes("Nous avons 2500 clients et 4200 avis.")).toEqual([]);
  });

  it("ignore montants, dates, heures, numéros de commande et de téléphone", () => {
    const text = [
      "Confirmation de commande n° 123456",
      "Montant : 4999 €",
      "Code promo valable jusqu'au 15/12/2026 à 12:30",
      "Votre code postal 75001",
      "Appelez le 0612345678 pour confirmer",
      "Confirmation : remise de 20%, soit 1500 XOF",
      "© 2026 Société, confirmation envoyée le 3 décembre 2026",
    ].join("\n");
    expect(extractCodes(text)).toEqual([]);
  });

  it("ne garde que 4 à 8 chiffres", () => {
    expect(extractCodes("code 123")).toEqual([]);
    expect(extractCodes("code 123456789")).toEqual([]);
  });

  it("renvoie au plus trois codes, sans doublon", () => {
    const codes = extractCodes("code 1111\ncode 2222\ncode 3333\ncode 4444\ncode 1111");
    expect(codes.length).toBeLessThanOrEqual(3);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("gère un texte vide ou nul", () => {
    expect(extractCodes(null)).toEqual([]);
    expect(extractCodes("")).toEqual([]);
  });
});

describe("extractLinks", () => {
  it("extrait les liens http(s) du texte et retire la ponctuation finale", () => {
    const links = extractLinks("Cliquez : https://app.example/verify?t=1. Ou https://exemple.fr/aide).", null);
    expect(links.map((l) => l.url)).toEqual(["https://app.example/verify?t=1", "https://exemple.fr/aide"]);
    expect(links[0]).toMatchObject({ host: "app.example", likelyAction: true, deceptiveText: null });
  });

  it("ignore les schémas dangereux et les identifiants dans l'URL", () => {
    const links = extractLinks(
      "https://banque.example@pirate.example/login",
      '<a href="javascript:alert(1)">x</a><a href="data:text/html,x">y</a><a href="ftp://x.example">z</a>',
    );
    expect(links).toEqual([]);
  });

  it("signale un texte de lien trompeur", () => {
    const [link] = extractLinks(null, '<a href="https://pirate.example/login">https://banque.example/securite</a>');
    expect(link).toMatchObject({ host: "pirate.example", deceptiveText: "banque.example" });
  });

  it("ne signale pas un sous-domaine du même site", () => {
    const [link] = extractLinks(null, '<a href="https://mail.banque.example/x">www.banque.example</a>');
    expect(link.deceptiveText).toBeNull();
  });

  it("affiche le domaine réel des noms internationalisés (punycode)", () => {
    const [link] = extractLinks("https://раураl.example/login", null);
    expect(link.host).toMatch(/^xn--/);
  });

  it("limite le nombre de liens", () => {
    const text = Array.from({ length: 80 }, (_, i) => `https://e${i}.example/`).join(" ");
    expect(extractLinks(text, null)).toHaveLength(50);
  });
});

describe("sanitizeEmailHtml", () => {
  const clean = (html: string) => sanitizeEmailHtml(html).html;

  it.each([
    ["script", "<p>a</p><script>alert(1)</script>", /script|alert/i],
    ["SCRIPT majuscule", "<SCRIPT>alert(1)</SCRIPT>", /script|alert/i],
    ["onerror", '<img src=x onerror="alert(1)">', /onerror|alert/i],
    ["onclick", '<p onclick="alert(1)">x</p>', /onclick/i],
    ["javascript: dans href", '<a href="javascript:alert(1)">x</a>', /javascript/i],
    ["svg onload", "<svg onload=alert(1)><circle/></svg>", /svg|onload/i],
    ["iframe", '<iframe src="https://x.example"></iframe>', /iframe/i],
    ["object/embed", '<object data="x"></object><embed src="x">', /object|embed/i],
    ["formulaire", '<form action="https://x.example"><input name="p"><button>ok</button></form>', /form|input|button/i],
    ["meta refresh", '<meta http-equiv="refresh" content="0;url=https://x.example">', /meta|refresh/i],
    ["base", '<base href="https://x.example/">', /base/i],
    ["link stylesheet", '<link rel="stylesheet" href="https://x.example/a.css">', /link|stylesheet/i],
    ["style @import", "<style>@import url(https://x.example/a.css)</style><p>a</p>", /import|style>/i],
    ["css url()", '<div style="background:url(https://track.example/p.gif)">a</div>', /url\(|track/i],
    ["css expression", '<div style="width: expression(alert(1))">a</div>', /expression/i],
    ["image distante", '<img src="https://track.example/pixel.gif">', /track\.example/i],
    ["image svg en data:", '<img src="data:image/svg+xml;base64,PHN2Zz4=">', /svg\+xml/i],
    ["mXSS math/mglyph", "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>", /math|mglyph|onerror/i],
    ["balise cassée", "<scr<script>ipt>alert(1)</script>", /<script/i],
    ["commentaire conditionnel", "<!--[if gte mso 9]><script>alert(1)</script><![endif]-->", /script/i],
    ["textarea", "<textarea><script>alert(1)</script></textarea>", /script|textarea/i],
  ])("neutralise : %s", (_name, input, forbidden) => {
    expect(clean(input)).not.toMatch(forbidden);
  });

  it("retire les href et affiche le domaine réel des liens", () => {
    const out = clean('<a href="https://pirate.example/x" title="t">Cliquez</a>');
    expect(out).not.toContain("href");
    expect(out).toContain('data-host="pirate.example"');
    expect(out).toContain("Cliquez");
  });

  it("compte et remplace les images distantes", () => {
    const result = sanitizeEmailHtml('<img src="https://a.example/1.png" alt="logo"><img src="http://b.example/2.png">');
    expect(result.blockedImages).toBe(2);
    expect(result.html).toContain("[image bloquée] logo");
    expect(result.html).not.toMatch(/src=/);
  });

  it("conserve les images intégrées sûres et la mise en forme simple", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const out = clean(`<table><tr><td style="color: #333; padding: 4px">Bonjour <b>Awa</b></td></tr></table><img src="${png}">`);
    expect(out).toContain("<b>Awa</b>");
    expect(out).toContain("color:#333");
    expect(out).toContain(png);
  });
});

describe("htmlToText", () => {
  it("convertit le HTML en texte lisible et décode les entités", () => {
    expect(htmlToText("<p>Bonjour&nbsp;Awa</p><p>Code : <b>123456</b></p><script>x()</script>")).toBe(
      "Bonjour Awa\nCode : 123456",
    );
    expect(htmlToText("a &amp; b &lt;c&gt;")).toBe("a & b <c>");
  });
});
