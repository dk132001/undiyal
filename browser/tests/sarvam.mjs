// Opt-in, metered. Never load browser state, files from users, or a ledger.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const key = process.env.SARVAM_API_KEY?.trim();
if (!key) throw Error("Provide SARVAM_API_KEY for the opt-in integration run");
const prompt =
  readFileSync("../backend/sarvam.go", "utf8")
    .replaceAll("\r\n", "\n")
    .split("prompt := `")[1]
    .split("` + today")[0] +
  new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const scripts = {
  en: "Latin",
  ta: "Tamil",
  hi: "Devanagari",
  te: "Telugu",
  kn: "Kannada",
  ml: "Malayalam",
  mr: "Devanagari",
  bn: "Bengali",
  gu: "Gujarati",
  pa: "Gurmukhi",
  od: "Oriya",
};
async function post(path, data) {
  const form = data instanceof FormData;
  const res = await fetch("https://api.sarvam.ai" + path, {
    method: "POST",
    redirect: "error",
    headers: {
      connection: "close",
      "api-subscription-key": key,
      ...(form ? {} : { "content-type": "application/json" }),
    },
    body: form ? data : JSON.stringify(data),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw Error("HTTP " + res.status);
  return res.json();
}
const selected = process.argv.slice(2);
assert(selected.every((x) => Object.hasOwn(scripts, x)));
for (const lang of selected.length ? new Set(selected) : Object.keys(scripts)) {
  const code = lang + "-IN",
    english = "I spent fifty rupees on tea today.";
  let stage = "Mayura";
  try {
    const text = (
      await post("/translate", {
        model: "mayura:v1",
        input:
          lang === "en"
            ? "நான் இன்று தேநீருக்கு ஐம்பது ரூபாய் செலவு செய்தேன்."
            : english,
        source_language_code: lang === "en" ? "ta-IN" : "en-IN",
        target_language_code: code,
      })
    ).translated_text;
    assert(
      typeof text === "string" &&
        new RegExp("\\p{Script=" + scripts[lang] + "}", "u").test(text),
    );
    stage = "Bulbul";
    const audio = await post("/text-to-speech", {
      text,
      target_language_code: code,
      speaker: "priya",
      model: "bulbul:v3",
      speech_sample_rate: 16000,
    });
    const wav = Buffer.from(audio.audios[0], "base64");
    assert(wav.length > 3200 && wav.toString("ascii", 0, 4) === "RIFF");
    let transcript;
    for (const path of ["/speech-to-text", "/v2/dictate"]) {
      const f = new FormData();
      f.append("file", new Blob([wav], { type: "audio/wav" }), "note.wav");
      if (path === "/speech-to-text") {
        stage = "Saaras";
        f.append("model", "saaras:v4");
        f.append("mode", "codemix");
        f.append("language_code", code);
      } else {
        stage = "Dictate";
        f.append("language_code", "auto");
      }
      const result = await post(path, f);
      const words = result.transcript || result.text;
      assert(typeof words === "string" && words.trim().length > 2);
      if (stage === "Saaras") transcript = words;
    }
    stage = "105B amount";
    const answer = await post("/v2/chat/completions", {
      model: "sarvam-105b",
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: transcript },
      ],
    });
    const expenses = JSON.parse(
      answer.choices[0].message.content
        .replace(/^```(?:json)?|```$/g, "")
        .trim(),
    ).expenses;
    assert(expenses.length === 1 && Number(expenses[0].amount) === 50);
    stage = "Prism";
    const result = await post("/v2/systemone", {
      model: "sarvam-prism",
      state: text,
      questions: {
        category: {
          type: "choice",
          instructions:
            "Choose the most likely expense category for this shop or purchase description in India. Choose Other if uncertain or a person.",
          criteria: { c0: "Food", c1: "Travel", c2: "Other" },
        },
      },
    });
    assert(/c0|Food/i.test(JSON.stringify(result.answers.category)));
    console.log(lang, "PASS");
  } catch (e) {
    console.error(
      lang,
      stage,
      /^HTTP \d+$/.test(e.message) ? e.message : e.cause?.code || e.name,
    );
    process.exitCode = 1;
    if (/^HTTP (401|403|429)$/.test(e.message)) break;
  }
}
