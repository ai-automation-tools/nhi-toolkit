import { strict as assert } from "node:assert";
import { test } from "node:test";
import { HttpError, MAX_TRIES, ReadOnlyClient, retryDelay, type HttpPolicy } from "../src/http.ts";
import { checkNoLiteralSecrets, isReference, resolveSecret } from "../src/secrets.ts";
import { recordingFetch } from "./recording.ts";

const POLICY: HttpPolicy = {
  hosts: ["api.example.com", "login.example.com"],
  readPosts: ["https://login.example.com/token"],
  denyPaths: [/\/credentials\/secrets/, /\/Retrieve$/],
};
const client = (routes: Record<string, unknown>, extra: Partial<ConstructorParameters<typeof ReadOnlyClient>[1]> = {}) => {
  const rec = recordingFetch(routes);
  const sleeps: number[] = [];
  const c = new ReadOnlyClient(POLICY, { fetch: rec.fetch, sleep: async (ms) => void sleeps.push(ms), random: () => 0.5, ...extra });
  return { c, rec, sleeps };
};
const refused = async (p: Promise<unknown>, message: RegExp) =>
  assert.rejects(p, (e) => e instanceof HttpError && message.test(e.message) && e.status === null);

test("GET to an allowed host returns JSON", async () => {
  const { c, rec } = client({ "GET https://api.example.com/v1/apps?limit=2": { value: [1, 2] } });
  assert.deepEqual(await c.get("https://api.example.com/v1/apps?limit=2"), { value: [1, 2] });
  assert.deepEqual(rec.unexpected, []);
});

test("refuses other hosts, http, credentials in the URL, denied paths and unlisted POSTs, before any call", async () => {
  const { c, rec } = client({});
  await refused(c.get("https://evil.example.net/x"), /host not allowed/);
  await refused(c.get("http://api.example.com/x"), /https only/);
  await refused(c.get("https://user:pw@api.example.com/x"), /credentials in the URL/);
  await refused(c.get("https://api.example.com/api/v1/apps/1/credentials/secrets"), /credential-retrieval path/);
  await refused(c.get("https://api.example.com/service/core/v4/Me/Retrieve"), /credential-retrieval path/);
  await refused(c.post("https://api.example.com/v1/apps", "{}"), /not a listed read/);
  await refused(c.get("not a url"), /not a URL/);
  assert.deepEqual(rec.seen, []);
});

test("a listed read POST goes through", async () => {
  const { c } = client({ "POST https://login.example.com/token": { access_token: "x" } });
  assert.deepEqual(await c.post("https://login.example.com/token", "grant_type=client_credentials"), { access_token: "x" });
});

test("429 and 503 retry with Retry-After or backoff, at most MAX_TRIES times", async () => {
  let n = 0;
  const answers = [
    new Response("", { status: 429, headers: { "retry-after": "2" } }),
    new Response("", { status: 503 }),
    new Response(JSON.stringify({ ok: true }), { status: 200 }),
  ];
  const { c, sleeps } = client({}, { fetch: async () => answers[n++] });
  assert.deepEqual(await c.get("https://api.example.com/x"), { ok: true });
  assert.deepEqual(sleeps, [2000, 1000]);

  const always = client({}, { fetch: async () => new Response("", { status: 429 }) });
  await assert.rejects(always.c.get("https://api.example.com/x"), (e) => e instanceof HttpError && e.status === 429 && /after 5 tries/.test(e.message));
  assert.equal(always.sleeps.length, MAX_TRIES - 1);
});

test("getLinked returns the Link rel=next URL among several links, or null", async () => {
  const link = '<https://api.example.com/v1/logs?limit=2>; rel="self", <https://api.example.com/v1/logs?after=x>; rel="next"';
  const { c } = client({
    "GET https://api.example.com/v1/logs?limit=2": new Response("[1]", { headers: { link } }),
    "GET https://api.example.com/v1/logs?after=x": new Response("[2]", { headers: { link: '<https://api.example.com/v1/logs?after=x>; rel="self"' } }),
  });
  assert.deepEqual(await c.getLinked("https://api.example.com/v1/logs?limit=2"), { body: [1], next: "https://api.example.com/v1/logs?after=x" });
  assert.deepEqual(await c.getLinked("https://api.example.com/v1/logs?after=x"), { body: [2], next: null });
});

test("a 429 with only Okta's x-rate-limit-reset waits until that second", async () => {
  const answers = [new Response("", { status: 429, headers: { "x-rate-limit-reset": "1000005" } }), Response.json([])];
  let n = 0;
  const { c, sleeps } = client({}, { fetch: async () => answers[n++], now: () => 1_000_000_000 });
  assert.deepEqual(await c.get("https://api.example.com/v1/x"), []);
  assert.deepEqual(sleeps, [5000]);
});

test("retryDelay reads seconds or a date, caps at 30 s, and jitters the backoff", () => {
  assert.equal(retryDelay(1, "3", () => 0.5, 0), 3000);
  assert.equal(retryDelay(1, new Date(10_000).toUTCString(), () => 0.5, 4_000), 6000);
  assert.equal(retryDelay(1, "999", () => 0.5, 0), 30_000);
  assert.equal(retryDelay(3, null, () => 0, 0), 1000);
  assert.equal(retryDelay(3, null, () => 1, 0), 3000);
});

test("errors name the method, host, path and status, never a header or the query", async () => {
  const { c } = client({ "GET https://api.example.com/x?token=abc": new Response("nope", { status: 401 }) });
  const err = await c.get("https://api.example.com/x?token=abc", { Authorization: "Bearer SECRET-VALUE" }).catch((e: Error) => e);
  assert.equal((err as Error).message, "GET api.example.com/x answered 401");
  const down = client({}, { fetch: async () => { throw new Error("connect ECONNREFUSED Bearer SECRET-VALUE"); } });
  const e2 = await down.c.get("https://api.example.com/x", { Authorization: "Bearer SECRET-VALUE" }).catch((e: Error) => e);
  assert.equal((e2 as Error).message, "GET api.example.com/x failed to connect");
  const junk = client({ "GET https://api.example.com/x": new Response("<html>", { status: 200 }) });
  await assert.rejects(junk.c.get("https://api.example.com/x"), /isn't JSON/);
});

test("a call past its deadline is a timeout", async () => {
  const c = new ReadOnlyClient({ ...POLICY, deadlineMs: 20 }, {
    // A real fetch holds a socket open; this fake holds a timer, or AbortSignal.timeout's unref'd
    // timer would let the event loop end before the deadline fires.
    fetch: (_u, init) => new Promise((_r, reject) => {
      const hold = setTimeout(() => reject(new Error("the deadline never fired")), 5_000);
      init.signal!.addEventListener("abort", () => { clearTimeout(hold); reject(init.signal!.reason); });
    }),
  });
  await assert.rejects(c.get("https://api.example.com/slow"), /GET api\.example\.com\/slow timed out/);
});

test("secrets: env: and cmd: resolve at call time; a value is refused", async () => {
  assert.equal(await resolveSecret("env:NHI_T", { env: { NHI_T: "s3cret" } }), "s3cret");
  await assert.rejects(resolveSecret("env:NHI_T", { env: {} }), /environment variable NHI_T is not set/);
  assert.equal(await resolveSecret("cmd:vault read x", { run: async (c) => `${c === "vault read x" ? "abc" : ""}\n` }), "abc");
  await assert.rejects(resolveSecret("cmd:x", { run: async () => "  " }), /printed nothing/);
  await assert.rejects(resolveSecret("hunter2"), /never the value itself/);
  assert.equal(isReference("env:1BAD"), false);
});

test("a real cmd: reference runs in the shell and its output is trimmed", async () => {
  assert.equal(await resolveSecret("cmd:node -e \"process.stdout.write('tok\\n')\""), "tok");
  await assert.rejects(resolveSecret("cmd:node -e \"process.exit(3)\""), /cmd: reference failed \(exit 3\)/);
});

test("a config holding a credential value is refused, naming the field only", () => {
  assert.doesNotThrow(() => checkNoLiteralSecrets({ instances: { "entra:x": { tenantId: "t", clientSecret: "env:S" } } }));
  assert.throws(() => checkNoLiteralSecrets({ instances: { "entra:x": { clientSecret: "abc123" } } }),
    (e: Error) => e.message === 'config.instances.entra:x.clientSecret must be env:NAME or cmd:<command>, never the value itself');
  const token = `ghp_${"FAKE".repeat(9)}`;
  assert.throws(() => checkNoLiteralSecrets({ note: token }), (e: Error) => /config\.note holds what looks like a credential/.test(e.message) && !e.message.includes("ghp_"));
});
