async function assist(path, bytes, key) {
  if (!key) throw Error(self.hostedAI ? "Enable Sarvam AI at the top of the page first." : "Set an optional Sarvam API key for this tab first.");
  const headers = { "api-subscription-key": key };
  let endpoint, body;
  if (path === "dictate") {
    endpoint = "/v2/dictate";
    body = new FormData();
    body.append("file", new Blob([bytes], { type: "audio/wav" }), "note.wav");
    body.append("language_code", "auto");
  } else {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    headers["Content-Type"] = "application/json";
    if (path === "prism") {
      endpoint = "/v2/systemone";
      body = JSON.stringify({
        model: "sarvam-prism",
        state: data.hint,
        questions: {
          category: {
            type: "choice",
            instructions:
              "Choose the most likely expense category for this shop or purchase description in India. Choose Other if uncertain or a person.",
            criteria: data.criteria,
          },
        },
      });
    } else if (path === "mayura") {
      endpoint = "/translate";
      body = JSON.stringify({
        model: "mayura:v1",
        input: data.text,
        source_language_code: "en-IN",
        target_language_code: data.lang + "-IN",
      });
    } else throw Error("Unsupported request");
  }
  const res = await fetch("https://api.sarvam.ai" + endpoint, {
    method: "POST",
    headers,
    body,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(35000),
  });
  if (!res.ok)
    throw Error(
      "Sarvam " +
        path +
        " returned " +
        res.status +
        (self.hostedAI ? ". Try again later or use local tools." : ". Check key, model access and credits."),
    );
  const out = await res.json();
  if (path === "prism") {
    const a = out.answers?.category;
    if (!a?.choice || !Number.isFinite(a.confidence))
      throw Error("No reliable suggestion.");
    return { choice: a.choice, confidence: a.confidence };
  }
  const text = path === "dictate" ? out.text : out.translated_text;
  if (!text?.trim()) throw Error("No text returned. Please retry.");
  return { text, degraded: !!out.degraded };
}
