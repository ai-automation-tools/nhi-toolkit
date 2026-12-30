import { test } from "node:test";
import assert from "node:assert/strict";
import { aws, parseAwsKey } from "../src/adapters.ts";

// Fake on purpose: AWS's prefixes and lengths, nothing else real about them.
const ID = "AKIAFAKEFAKEFAKEFAKE";
const SECRET = "FAKE".repeat(10);
const KEY = `${ID}:${SECRET}`;
const TEMP_ID = "ASIAFAKEFAKEFAKEFAKE";
const SESSION = "FAKEsession/token+FAKE==";
const TEMP = `${TEMP_ID}:${SECRET}:${SESSION}`;
const NOW = new Date("2026-12-29T12:00:00.000Z");

const xml = (code: string) =>
  `<ErrorResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><Error><Type>Sender</Type><Code>${code}</Code><Message>m</Message></Error></ErrorResponse>`;
const IDENTITY =
  `<GetCallerIdentityResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><GetCallerIdentityResult><Arn>arn:aws:iam::123456789012:user/fake</Arn><UserId>AIDAFAKE</UserId><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`;
const answering = (body: string, status: number): typeof fetch => async () => new Response(body, { status });

for (const [name, fetchFn, want] of [
  ["a caller identity is alive", answering(IDENTITY, 200), "alive"],
  ["InvalidClientTokenId is dead", answering(xml("InvalidClientTokenId"), 403), "dead"],
  ["ExpiredToken is dead", answering(xml("ExpiredToken"), 403), "dead"],
  ["ExpiredTokenException, the name AWS documents, is dead", answering(xml("ExpiredTokenException"), 403), "dead"],
  ["SignatureDoesNotMatch is unknown (the key exists, the secret is wrong)", answering(xml("SignatureDoesNotMatch"), 403), "unknown"],
  ["RequestExpired (a wrong local clock) is unknown", answering(xml("RequestExpired"), 400), "unknown"],
  ["Throttling is unknown", answering(xml("Throttling"), 400), "unknown"],
  ["a 429 is unknown", answering("", 429), "unknown"],
  ["a 500 is unknown", answering(xml("InternalFailure"), 500), "unknown"],
  ["a 503 naming a dead code is still unknown", answering(xml("InvalidClientTokenId"), 503), "unknown"],
  ["a 403 that isn't from STS is unknown", answering("<html>blocked by proxy</html>", 403), "unknown"],
  ["a 200 that isn't from STS is unknown", answering("<html>sign in to wifi</html>", 200), "unknown"],
  ["a network error is unknown", async () => { throw new TypeError("fetch failed"); }, "unknown"],
] as const) {
  test(`aws: ${name}`, async () => {
    assert.equal(await aws(KEY, fetchFn, undefined, NOW), want);
  });
}

test("aws: a request that outlasts the timeout is unknown", async () => {
  const hang: typeof fetch = (_url, init) =>
    new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
  assert.equal(await aws(KEY, hang, 20, NOW), "unknown");
});

test("aws: a line that isn't a whole key is unknown and never sent", async () => {
  const never: typeof fetch = () => assert.fail("no request may be made");
  // STS answers InvalidClientTokenId for a temporary key sent without its session token, which
  // would read as dead, so an incomplete line must stop here.
  for (const line of [ID, `${ID}:`, `${ID}:short`, `${TEMP_ID}:${SECRET}`, `${KEY}:${SESSION}`, `ghp_FAKE:${SECRET}`]) {
    assert.equal(parseAwsKey(line), undefined);
    assert.equal(await aws(line, never, undefined, NOW), "unknown");
  }
});

// The expected signatures were computed for these exact requests with AWS's own signer
// (@smithy/signature-v4, the one the AWS SDK for JavaScript uses).
for (const [name, signature, line, id, session, signedHeaders] of [
  ["a long-term key", "17ea64e63c9c65f6cc56c5e6fefc3c7ca27222b74af932024f6953417524ae2f", KEY, ID, null, "content-type;host;x-amz-date"], // gitleaks:allow (signature of a fake key)
  ["a temporary key", "ec438cb81a60e966b265116ca7d2269822abbb408392112690e39797a0b0067c", TEMP, TEMP_ID, SESSION, "content-type;host;x-amz-date;x-amz-security-token"], // gitleaks:allow (signature of a fake key)
] as const) {
  test(`aws: signs GetCallerIdentity as AWS's signer does, for ${name}, and never sends the secret`, async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    await aws(line, async (url, init) => {
      seen = { url: String(url), init: init! };
      return new Response(IDENTITY, { status: 200 });
    }, undefined, NOW);
    const h = new Headers(seen!.init.headers);
    assert.equal(seen!.url, "https://sts.amazonaws.com/");
    assert.equal(seen!.init.method, "POST");
    assert.equal(seen!.init.body, "Action=GetCallerIdentity&Version=2011-06-15");
    assert.equal(h.get("x-amz-date"), "20261229T120000Z");
    assert.equal(h.get("x-amz-security-token"), session);
    assert.equal(
      h.get("authorization"),
      `AWS4-HMAC-SHA256 Credential=${id}/20261229/us-east-1/sts/aws4_request, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    );
    assert.ok(!JSON.stringify([seen!.url, [...h], seen!.init.body]).includes(SECRET));
  });
}
