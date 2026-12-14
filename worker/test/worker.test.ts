import PostalMime from "postal-mime";
import { describe, expect, it, vi } from "vitest";
import { inboundPayloadSchema } from "../../lib/inbound/schema";
import { DEFAULT_MAX_MESSAGE_BYTES, TemporaryFailure, handleEmail, runScheduled, type IncomingEmail } from "../src/handler";
import { buildPayload, computeDedupKey, parseCloudflareAuthResults, truncateUtf8 } from "../src/normalize";

const CRLF = "\r\n";
const mime = (lines: string[]) => lines.join(CRLF);

const MULTIPART = mime([
  "Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom=app.example; dkim=pass (signature ok) header.d=app.example; dmarc=pass",
  "Authentication-Results: autre.example; dmarc=fail",
  "Received: from mail.app.example by mx.cloudflare.net",
  "From: =?UTF-8?Q?Service_d=C3=A9mo?= <no-reply@app.example>",
  "To: abc123@boite.test",
  "Subject: =?UTF-8?B?Vm90cmUgY29kZSBkZSB2w6lyaWZpY2F0aW9u?=",
  "Message-ID: <42.abc@app.example>",
  "Date: Tue, 15 Dec 2026 10:00:00 +0100",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b1"',
  "",
  "--b1",
  'Content-Type: multipart/alternative; boundary="b2"',
  "",
  "--b2",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Votre code de v=C3=A9rification : 482913",
  "--b2",
  "Content-Type: text/html; charset=utf-8",
  "",
  '<p>Votre code : <b>482913</b> <a href="https://app.example/verify">V&eacute;rifier</a></p>',
  "--b2--",
  "--b1",
  'Content-Type: application/pdf; name="facture.pdf"',
  'Content-Disposition: attachment; filename="facture.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  "JVBERi0xLjQK",
  "--b1--",
  "",
]);

function fakeMessage(raw: string, overrides: Partial<IncomingEmail> = {}) {
  const bytes = new TextEncoder().encode(raw);
  const setReject = vi.fn();
  const message: IncomingEmail = {
    from: "bounce@app.example",
    to: "ABC123@boite.test",
    raw: new Response(bytes).body!,
    rawSize: bytes.byteLength,
    setReject,
    ...overrides,
  };
  return { message, setReject };
}

const env = { APP_URL: "https://app.exemple.test", INBOUND_WEBHOOK_SECRET: "s".repeat(40), CRON_SECRET: "c".repeat(40) };

describe("normalisation (contrat v1)", () => {
  it("produit un payload accepté tel quel par le schéma de l'application", async () => {
    const parsed = await PostalMime.parse(MULTIPART);
    const payload = await buildPayload({ parsed, envelopeFrom: "bounce@app.example", envelopeTo: "ABC123@Boite.test", rawSize: 1234 });
    expect(inboundPayloadSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({
      envelope: { to: "abc123@boite.test" },
      from: { address: "no-reply@app.example", name: "Service démo" },
      subject: "Votre code de vérification",
      date: "2026-12-15T09:00:00.000Z",
      truncated: false,
      auth: { spf: "pass", dkim: "pass", dmarc: "pass" },
    });
    expect(payload.text).toContain("482913");
    expect(payload.html).toContain("<b>482913</b>");
    expect(payload.attachments).toEqual([{ filename: "facture.pdf", mimeType: "application/pdf", size: 9 }]);
  });

  it("n'utilise que le premier Authentication-Results, et seulement s'il vient de Cloudflare", () => {
    const h = (value: string) => ({ key: "authentication-results", originalKey: "Authentication-Results", value });
    expect(parseCloudflareAuthResults([h("autre.example; dmarc=pass"), h("mx.cloudflare.net; dmarc=fail")])).toBeNull();
    expect(parseCloudflareAuthResults([h("mx.cloudflare.net (commentaire); spf=softfail; dmarc=none")])).toEqual({
      spf: "softfail",
      dmarc: "none",
    });
    expect(parseCloudflareAuthResults([])).toBeNull();
  });

  it("tronque en octets UTF-8 sans couper un caractère", () => {
    const { value, truncated } = truncateUtf8("éé€", 4);
    expect(truncated).toBe(true);
    expect(value).toBe("éé");
    expect(truncateUtf8("abc", 10)).toEqual({ value: "abc", truncated: false });
  });

  it("la clé d'idempotence est stable entre réessais et propre à chaque destinataire", async () => {
    const withExtraHeader = "Received: from relais.example by mx.cloudflare.net; Wed, 16 Dec 2026 00:00:00 +0000\r\n" + MULTIPART;
    const a = await PostalMime.parse(MULTIPART);
    const b = await PostalMime.parse(withExtraHeader);
    const pa = await buildPayload({ parsed: a, envelopeFrom: "x@y", envelopeTo: "abc123@boite.test", rawSize: 1 });
    const pb = await buildPayload({ parsed: b, envelopeFrom: "x@y", envelopeTo: "ABC123@boite.test", rawSize: 2 });
    expect(pa.dedupKey).toBe(pb.dedupKey);
    const other = await buildPayload({ parsed: a, envelopeFrom: "x@y", envelopeTo: "autre@boite.test", rawSize: 1 });
    expect(other.dedupKey).not.toBe(pa.dedupKey);
  });

  it("sans Message-ID, la clé dépend du contenu", async () => {
    const parts = { messageId: null, fromAddress: "a@b.test", subject: "s", date: null, text: "t", html: null };
    expect(await computeDedupKey("x@d.test", parts)).toBe(await computeDedupKey("X@D.TEST", parts));
    expect(await computeDedupKey("x@d.test", parts)).not.toBe(await computeDedupKey("x@d.test", { ...parts, text: "u" }));
  });
});

describe("gestionnaire e-mail", () => {
  it("transmet le payload avec le secret et ne rejette pas en cas de succès", async () => {
    const fetchMock = vi.fn(async () => new Response('{"status":"stored"}', { status: 200 }));
    const { message, setReject } = fakeMessage(MULTIPART);
    await handleEmail(message, env, fetchMock as unknown as typeof fetch);
    expect(setReject).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://app.exemple.test/api/webhooks/inbound");
    expect(new Headers(init.headers).get("x-webhook-secret")).toBe(env.INBOUND_WEBHOOK_SECRET);
    expect(inboundPayloadSchema.safeParse(JSON.parse(String(init.body))).success).toBe(true);
  });

  it.each([
    [404, "Adresse inconnue ou expirée"],
    [429, "Boîte pleine"],
    [422, "Message refusé"],
    [413, "Message refusé"],
  ])("réponse %i : rejet SMTP permanent", async (status, reason) => {
    const { message, setReject } = fakeMessage(MULTIPART);
    await handleEmail(message, env, (async () => new Response("{}", { status })) as unknown as typeof fetch);
    expect(setReject).toHaveBeenCalledWith(reason);
  });

  it.each([401, 500, 503])("réponse %i : échec temporaire (l'expéditeur réessaiera)", async (status) => {
    const { message, setReject } = fakeMessage(MULTIPART);
    await expect(
      handleEmail(message, env, (async () => new Response("{}", { status })) as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(TemporaryFailure);
    expect(setReject).not.toHaveBeenCalled();
  });

  it("application injoignable : échec temporaire", async () => {
    const { message } = fakeMessage(MULTIPART);
    const failing = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    await expect(handleEmail(message, env, failing)).rejects.toBeInstanceOf(TemporaryFailure);
  });

  it("rejette un message trop gros sans l'analyser ni appeler l'application", async () => {
    const fetchMock = vi.fn();
    const { message, setReject } = fakeMessage(MULTIPART, { rawSize: DEFAULT_MAX_MESSAGE_BYTES + 1 });
    await handleEmail(message, env, fetchMock as unknown as typeof fetch);
    expect(setReject).toHaveBeenCalledWith("Message trop volumineux");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse de fonctionner sans configuration (échec temporaire)", async () => {
    const { message } = fakeMessage(MULTIPART);
    await expect(handleEmail(message, { APP_URL: "", INBOUND_WEBHOOK_SECRET: "" })).rejects.toBeInstanceOf(TemporaryFailure);
  });
});

describe("tâches planifiées", () => {
  it("appelle le nettoyage et la réconciliation avec le secret de cron", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    await runScheduled(env, fetchMock as unknown as typeof fetch);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url]) => url)).toEqual([
      "https://app.exemple.test/api/cron/cleanup",
      "https://app.exemple.test/api/cron/check-payments",
    ]);
    for (const [, init] of calls) expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${env.CRON_SECRET}`);
  });
});
