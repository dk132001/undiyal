// Run with node --test test-gateway.mjs (Node 22.15+).
// All fixtures are synthetic. Do not load real credentials or call real services.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { Readable } from "node:stream";

const secret = "test-only-server-key";
const host = "vault.example.test";
const origin = "https://" + host;
const data = {
  model: "mayura:v1",
  input: "hello",
  source_language_code: "en-IN",
  target_language_code: "ta-IN",
};
process.env.SARVAM_API_KEY = secret;
process.env.VERCEL_URL = host;
process.env.VERCEL_PROJECT_PRODUCTION_URL = host;
const requests = [];
const reservations = [];
let quotaError;
let upstream;
globalThis.fetch = async (url, init) => {
  requests.push(new Request(url, init));
  return upstream();
};
globalThis.mockReserve = async (...args) => {
  reservations.push(args);
  if (quotaError) throw quotaError;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./_quota.js") {
      return { shortCircuit: true, url: "data:text/javascript,export default globalThis.mockReserve" };
    }
    return next(specifier, context);
  },
});
const { default: handler } = await import("./api/ai.js");
test.beforeEach(() => {
  requests.length = reservations.length = 0;
  quotaError = null;
  process.env.SARVAM_API_KEY = secret;
  upstream = () => Response.json({ translated_text: "வணக்கம்" });
});

async function invoke({ method = "POST", route = "/translate", body = JSON.stringify(data), headers = {} } = {}) {
  const bytes = Buffer.from(body);
  const req = Object.assign(Readable.from([bytes]), {
    method, url: "/api/ai?route=" + encodeURIComponent(route), query: { route },
    headers: {
      host, origin, "content-type": "application/json", "content-length": String(bytes.length),
      "sec-fetch-site": "same-origin", ...headers,
    },
  });
  const out = new Headers();
  const res = {
    statusCode: 200,
    setHeader(k, v) { out.set(k, v); return this; },
    status(code) { this.statusCode = code; return this; },
    end(value) { this.body = String(value ?? ""); return this; },
    send(value) { return this.end(value); },
    json(value) { return this.end(JSON.stringify(value)); },
  };
  await handler(req, res);
  assert.equal(typeof res.body, "string");
  assert.doesNotMatch(res.body + JSON.stringify([...out]), /test-only-server-key|upstream-private-detail/);
  assert.match(out.get("cache-control") ?? "", /no-store/);
  assert.equal(out.has("set-cookie"), false);
  assert.equal(out.get("access-control-allow-origin") === "*", false);
  return res;
}

test("Mayura uses server credentials only, on the exact provider and with redirects blocked", async () => {
  const res = await invoke({ headers: { cookie: "private=fictional" } });
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).translated_text, "வணக்கம்");
  assert.equal(reservations.length, 1);
  assert.equal(requests.length, 1);
  const [call] = requests;
  assert.equal(call.url, "https://api.sarvam.ai/translate");
  assert.equal(call.method, "POST");
  assert.equal(call.redirect, "error");
  assert.equal(call.headers.get("api-subscription-key"), secret);
  assert.equal(call.headers.has("cookie"), false);
  assert.equal(call.headers.has("origin"), false);
  assert.deepEqual(await call.json(), data);
});

for (const [name, options, status] of [
  ["wrong method", { method: "GET" }, 405],
  ["cross-origin", { headers: { origin: "https://other.example.test" } }, 403],
  ["missing origin", { headers: { origin: undefined } }, 403],
  ["client credential", { headers: { "api-subscription-key": "dummy" } }, 403],
  ["arbitrary endpoint", { route: "https://other.example.test/translate" }],
  ["unknown route", { route: "/ledger" }],
  ["invalid content type", { headers: { "content-type": "text/plain" } }, 415],
  ["invalid JSON", { body: "{" }, 400],
  ["invalid model", { body: JSON.stringify({ ...data, model: "other" }) }, 400],
  ["oversized input", { body: "x".repeat(3 * 1024 * 1024 + 1) }, 413],
  ["oversized stream without length", { headers: { "content-length": undefined }, body: "x".repeat(32769) }, 413],
]) {
  test(name + " fails before quota or provider", async () => {
    const res = await invoke(options);
    if (status) assert.equal(res.statusCode, status);
    else assert.ok([400, 404].includes(res.statusCode));
    assert.equal(requests.length, 0);
    assert.equal(reservations.length, 0);
  });
}

test("missing provider secret disables AI", async () => {
  delete process.env.SARVAM_API_KEY;
  assert.equal((await invoke()).statusCode, 503);
  assert.equal(requests.length, 0);
});
test("quota blocks provider requests", async () => {
  quotaError = Object.assign(new Error("upstream-private-detail"), { status: 429 });
  assert.equal((await invoke()).statusCode, 429);
  assert.equal(reservations.length, 1);
  assert.equal(requests.length, 0);
});
test("quota outage fails closed without leaking diagnostics", async () => {
  quotaError = new Error("upstream-private-detail");
  assert.equal((await invoke()).statusCode, 503);
  assert.equal(requests.length, 0);
});
test("provider response containing the server key is suppressed", async () => {
  upstream = () => Response.json({ translated_text: secret });
  assert.equal((await invoke()).statusCode, 502);
  assert.equal(requests.length, 1);
});
test("provider errors never reflect private diagnostics", async () => {
  upstream = () => new Response("upstream-private-detail " + secret, { status: 500 });
  assert.equal((await invoke()).statusCode, 502);
  assert.equal(requests.length, 1);
});

test("Saaras accepts a silent PCM upload like the browser Go worker", async () => {
  const wav = Buffer.alloc(32044);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  const form = new FormData();
  form.append("model", "saaras:v4");
  form.append("mode", "codemix");
  form.append("file", new Blob([wav], { type: "application/octet-stream" }), "voice.wav");
  const encoded = new Response(form);
  upstream = () => Response.json({ transcript: "hello" });
  const res = await invoke({
    route: "/speech-to-text",
    body: Buffer.from(await encoded.arrayBuffer()),
    headers: { "content-type": encoded.headers.get("content-type") },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(requests.length, 1);
  const forwarded = await requests[0].formData();
  assert.equal(forwarded.get("mode"), "codemix");
  assert.equal(forwarded.get("file").size, wav.length);
});

test("Tamil advice can be translated back to English", async()=>{
 const res=await invoke({body:JSON.stringify({...data,source_language_code:"ta-IN",target_language_code:"en-IN",input:"வணக்கம்"})});
 assert.equal(res.statusCode,200);
});
