import { createHash } from "node:crypto";
import reserve from "./_quota.js";

export const config = { api: { bodyParser: false } };
const routes = new Set([
  "/v2/chat/completions", "/text-to-speech", "/translate", "/v2/systemone",
  "/speech-to-text", "/v2/dictate",
]);
const languages = /^(en|hi|ta|bn|te|gu|kn|ml|mr|pa|od)-IN$/;
const short = (s, n) => typeof s === "string" && s.trim() && s.length <= n;
const exact = (obj, names) => obj && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k));

// Pin the Go system instructions, normalizing only the date and language slots.
// Update SHA-256 values alongside prompt changes in the indicated Go sources.
const prompts = new Set([
  "972448a294010d665f1b80d46be39b8bc6e96c170b34ae4df1e2294f32452486", // sarvam.go
  "3965554d9e4e2cc6f187190acd11fcdd4b69f84c6766d0203698153f89b643d2", // statement_ai.go
  "109e185744c493a3846b39d9b02e36b557684c0675e5c7d85760893f3395f592", // coach.go
  "5936860bbe1f7913f8f782cd59e068113ad4b1a4b48cb5af1932ae4acfc08f20", // coach.go translation
  "3d42fd57e0208db4c48703dae3c359c7a36457fbfff62071cd8b47025e995f75", // insights.go
]);
function validPrompt(s) {
  if (!short(s, 2400)) return false;
  const normalized = s.replace(/(?<=Default date is today, )\d{4}-\d\d-\d\d$/, "")
    .replace(/^Explain spending patterns in (Tamil|English) /, "Explain spending patterns in %s ")
    .replace(/\b(Hindi|Bengali|Telugu|Gujarati|Kannada|Malayalam|Marathi|Punjabi|Odia)\b(?=\. Treat the text| script, with no quotes)/g, "LANG");
  return prompts.has(createHash("sha256").update(normalized).digest("hex"));
}

function validJSON(path, d) {
  if (path === "/translate")
    return exact(d, ["model", "input", "source_language_code", "target_language_code"]) &&
      d.model === "mayura:v1" && (d.source_language_code === "en-IN" ||
        (d.source_language_code === "ta-IN" && d.target_language_code === "en-IN")) &&
      typeof d.target_language_code === "string" && languages.test(d.target_language_code) && short(d.input, 1800);
  if (path === "/text-to-speech")
    return exact(d, ["text", "target_language_code", "speaker", "model", "speech_sample_rate"]) &&
      d.model === "bulbul:v3" && d.speaker === "priya" && d.speech_sample_rate === 16000 &&
      typeof d.target_language_code === "string" && languages.test(d.target_language_code) && short(d.text, 1800);
  if (path === "/v2/chat/completions") {
    if (!exact(d, ["model", "messages"]) || d.model !== "sarvam-105b" ||
        !Array.isArray(d.messages) || d.messages.length !== 2 ||
        !d.messages.every(m => exact(m, ["role", "content"]))) return false;
    const [sys, user] = d.messages;
    if (sys.role !== "system" || !validPrompt(sys.content) ||
        user.role !== "user" || !short(user.content, 6000)) return false;
    d.max_tokens = 2048;
    d.reasoning_effort = null;
    return true;
  }
  if (path === "/v2/systemone") {
    if (!exact(d, ["model", "state", "questions"]) || d.model !== "sarvam-prism" ||
        !short(d.state, 128) || !/^[\p{L}\p{M} &'-]{3,64}$/u.test(d.state) ||
        !exact(d.questions, ["category"])) return false;
    const q = d.questions.category;
    if (!exact(q, ["type", "instructions", "criteria"]) || q.type !== "choice" ||
        q.instructions !== "Choose the most likely expense category for this shop or purchase description in India. Choose Other if uncertain or a person." ||
        !q.criteria || typeof q.criteria !== "object" || Array.isArray(q.criteria)) return false;
    const entries = Object.entries(q.criteria);
    return entries.length > 0 && entries.length <= 250 &&
      entries.every(([k, v], i) => k === "c" + i && short(v, 96));
  }
  return false;
}

async function audioForm(path, type, bytes) {
  const raw = await new Response(bytes, {headers: {"content-type": type}}).formData();
  const speech = path === "/speech-to-text";
  const fields = speech ? {model: "saaras:v4", mode: "codemix"} : {language_code: "auto"};
  if (speech && raw.has("language_code")) {
    const hint = raw.get("language_code");
    if (typeof hint !== "string" || !languages.test(hint)) return;
    fields.language_code = hint;
  }
  if ([...raw].length !== Object.keys(fields).length + 1 ||
      !Object.entries(fields).every(([k, v]) => raw.get(k) === v)) return;
  const file = raw.get("file");
  if (!(file instanceof Blob)) return;
  const wav = Buffer.from(await file.arrayBuffer());
  if (wav.length < 46 || wav.length > 44 + 60 * 32000 || wav.length % 2 ||
      wav.toString("latin1", 0, 4) !== "RIFF" || wav.readUInt32LE(4) !== wav.length - 8 ||
      wav.toString("latin1", 8, 16) !== "WAVEfmt " || wav.readUInt32LE(16) !== 16 ||
      wav.readUInt32LE(20) !== 65537 || wav.readUInt32LE(24) !== 16000 ||
      wav.readUInt32LE(28) !== 32000 || wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
      wav.toString("latin1", 36, 40) !== "data" || wav.readUInt32LE(40) !== wav.length - 44) return;
  const clean = new FormData();
  for (const [k, v] of Object.entries(fields)) clean.append(k, v);
  clean.append("file", new Blob([wav], {type:"audio/wav"}), "voice.wav");
  return new Response(clean);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const fail = status => {
    res.statusCode = status;
    res.end(JSON.stringify({error: status === 429 ? "AI limit reached." : "AI unavailable."}));
  };
  if (req.method !== "POST") return fail(405);
  const {host, origin} = req.headers;
  if (!host || origin !== "https://" + host ||
      (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") ||
      req.headers["api-subscription-key"] || req.headers.authorization) return fail(403);
  const query = new URL(req.url, "https://localhost").searchParams;
  const path = query.get("route");
  if (query.size !== 1 || !routes.has(path)) return fail(400);
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) return fail(503);
  const audio = path === "/speech-to-text" || path === "/v2/dictate";
  let type = req.headers["content-type"] || "";
  const limit = audio ? 1950000 : 32768;
  if (Number(req.headers["content-length"]) > limit) return fail(413);
  if (req.headers["content-encoding"] || !(audio
      ? /^multipart\/form-data;\s*boundary=[A-Za-z0-9_-]{1,70}$/i
      : /^application\/json(?:;\s*charset=utf-8)?$/i).test(type)) return fail(415);
  let body;
  try {
    const parts = [];
    let n = 0;
    for await (const part of req) {
      const chunk = Buffer.from(part);
      if ((n += chunk.length) > limit) return fail(413);
      parts.push(chunk);
    }
    body = Buffer.concat(parts);
    // Some Node adapters consume the request stream before invoking the handler.
    // Never round-trip binary recordings through a string.
    if (!body.length && req.body !== undefined) {
      const parsed = req.body;
      if (Buffer.isBuffer(parsed)) body = parsed;
      else if (!audio && parsed && typeof parsed === "object")
        body = Buffer.from(JSON.stringify(parsed));
      else return fail(400);
      if (body.length > limit) return fail(413);
    }
    if (audio) {
      const clean = await audioForm(path, type, body);
      if (!clean) return fail(400);
      type = clean.headers.get("content-type");
      body = Buffer.from(await clean.arrayBuffer());
    } else {
      const data = JSON.parse(body.toString("utf8"));
      if (!validJSON(path, data)) return fail(400);
      body = Buffer.from(JSON.stringify(data));
    }
  } catch { return fail(400); }
  try {
    await reserve(req, path, body);
  } catch (err) { return fail(err?.status === 429 ? 429 : 503); }
  try {
    const upstream = await fetch("https://api.sarvam.ai" + path, {
      method: "POST", body, redirect: "error", cache: "no-store",
      headers: {"api-subscription-key": key, "Content-Type": type},
      signal: AbortSignal.timeout(30000),
    });
    if (!upstream.ok) return fail(upstream.status === 429 ? 429 : 502);
    const payload = await upstream.json();
    if (path === "/v2/chat/completions") {
      const content = payload?.choices?.[0]?.message?.content;
      if (!short(content, 64000)) return fail(502);
      payload.choices = [{message: {role: "assistant", content}}];
    }
    const result = JSON.stringify(payload);
    if (!result || result.includes(key) || Buffer.byteLength(result) > 2 * 1024 * 1024) return fail(502);
    res.statusCode = 200;
    res.end(result);
  } catch { return fail(502); }
}
