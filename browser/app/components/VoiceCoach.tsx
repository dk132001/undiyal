import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { AudioLines, Mic, Square, Volume2 } from "lucide-react";
import { formatINR as money, type InsightsData } from "./types";

type Requester = <T>(path: string, body?: BodyInit) => Promise<T>;
type Phase = "idle" | "listening" | "thinking" | "speaking";
type Intent = { intent?: string; period?: string; category?: string };
type AnswerLang = "en" | "hi" | "bn" | "ta" | "te" | "gu" | "kn" | "ml" | "mr" | "pa" | "od";

export type VoiceCoachHandle = { start: () => void };

type VoicePrompt = { text: string; ta: boolean };

export const VOICE_PROMPTS: VoicePrompt[] = [
  { text: "Where did most of my money go?", ta: false },
  { text: "Where can I save?", ta: false },
  { text: "Any unusual payments?", ta: false },
  { text: "வீண் செலவு எங்கே?", ta: true },
];

// English plus the ten Indian languages supported by Sarvam's bulbul:v3 speech model.
export const VOICE_LANGUAGES: { code: AnswerLang; label: string; name: string }[] = [
  { code: "en", label: "English", name: "English" },
  { code: "hi", label: "हिन्दी", name: "Hindi" },
  { code: "bn", label: "বাংলা", name: "Bengali" },
  { code: "ta", label: "தமிழ்", name: "Tamil" },
  { code: "te", label: "తెలుగు", name: "Telugu" },
  { code: "gu", label: "ગુજરાતી", name: "Gujarati" },
  { code: "kn", label: "ಕನ್ನಡ", name: "Kannada" },
  { code: "ml", label: "മലയാളം", name: "Malayalam" },
  { code: "mr", label: "मराठी", name: "Marathi" },
  { code: "pa", label: "ਪੰਜਾਬੀ", name: "Punjabi" },
  { code: "od", label: "ଓଡ଼ିଆ", name: "Odia" },
];

const SCRIPT_LANGS: { re: RegExp; code: AnswerLang }[] = [
  { re: /[\u0900-\u097F]/, code: "hi" },
  { re: /[\u0980-\u09FF]/, code: "bn" },
  { re: /[\u0A00-\u0A7F]/, code: "pa" },
  { re: /[\u0A80-\u0AFF]/, code: "gu" },
  { re: /[\u0B00-\u0B7F]/, code: "od" },
  { re: /[\u0B80-\u0BFF]/, code: "ta" },
  { re: /[\u0C00-\u0C7F]/, code: "te" },
  { re: /[\u0C80-\u0CFF]/, code: "kn" },
  { re: /[\u0D00-\u0D7F]/, code: "ml" },
];

// Voice questions pick their answer language from the transcript script.
// Devanagari is Hindi unless Marathi is already selected; Latin script keeps the selection.
export function detectLanguage(text: string, current: AnswerLang): AnswerLang {
  for (const s of SCRIPT_LANGS) {
    if (s.re.test(text)) return s.code === "hi" && current === "mr" ? "mr" : s.code;
  }
  return current;
}

function langMeta(code: AnswerLang) {
  return VOICE_LANGUAGES.find((l) => l.code === code) ?? VOICE_LANGUAGES[0];
}

function readableError(e: unknown, fallback: string) {
  const raw = e instanceof Error ? e.message : "";
  try {
    const parsed = JSON.parse(raw) as { error?: unknown };
    if (parsed && typeof parsed.error === "string" && parsed.error) return parsed.error;
  } catch {
    // not JSON; use the raw message below
  }
  return raw || fallback;
}

export type VoiceCoachProps = {
  api: Requester;
  data: InsightsData;
  scope: string;
  account: string;
  month: string;
  contextKey: string;
  recording: boolean;
  pct: number;
  defaultLang?: string;
  onBusy?: (busy: boolean) => void;
  record: (
    onText: (text: string) => void,
    onError: (message: string) => void,
  ) => void;
};

export const VoiceCoach = forwardRef<VoiceCoachHandle, VoiceCoachProps>(
  function VoiceCoach({ api, data, scope, account, month, contextKey, recording, pct, defaultLang, onBusy, record }, ref) {
    const [lang, setLang] = useState<AnswerLang>(() =>
      VOICE_LANGUAGES.some((l) => l.code === defaultLang)
        ? (defaultLang as AnswerLang)
        : "en",
    );
    useEffect(() => {
      if (VOICE_LANGUAGES.some((l) => l.code === defaultLang)) {
        setLang(defaultLang as AnswerLang);
      }
    }, [defaultLang]);
    const [question, setQuestion] = useState("");
    const [transcript, setTranscript] = useState("");
    const [answer, setAnswer] = useState("");
    const [answerLang, setAnswerLang] = useState<AnswerLang>("en");
    const [answerEnglish, setEnglish] = useState("");
    const [audioSrc, audioSrcSet] = useState("");
    const [audioBlocked, audioBlockedSet] = useState(false);
    const [phase, phaseSet] = useState<Phase>("idle");
    const [busy, busySet] = useState(false);
    const [error, errorSet] = useState("");
    const audio = useRef<HTMLAudioElement | null>(null);
    const answerBox = useRef<HTMLDivElement | null>(null);
    const wasRecording = useRef(false);
    const lastContext = useRef(contextKey);

    useEffect(() => {
      return () => {
        audio.current?.pause();
        audio.current = null;
      };
    }, []);

    // Account or date filter changed: clear any answer that belonged to the old view.
    useEffect(() => {
      if (lastContext.current === contextKey) return;
      lastContext.current = contextKey;
      stopAudio();
      audioSrcSet("");
      audioBlockedSet(false);
      setAnswer("");
      setEnglish("");
      setTranscript("");
      setQuestion("");
      errorSet("");
      busySet(false);
      phaseSet("idle");
    }, [contextKey]);

    useEffect(() => {
      if (recording) {
        wasRecording.current = true;
        phaseSet("listening");
      } else if (wasRecording.current) {
        wasRecording.current = false;
        phaseSet((p) => (p === "listening" ? "thinking" : p));
      }
    }, [recording]);

    const ta = lang === "ta";
    const L = (en: string, t: string) => (ta ? t : en);
    const activePhase: Phase = recording ? "listening" : phase;

    useEffect(() => {
      onBusy?.(busy || recording || activePhase === "speaking");
    }, [busy, recording, activePhase, onBusy]);

    useEffect(() => {
      return () => onBusy?.(false);
    }, [onBusy]);

    // On small screens the answer can sit below the fold: bring it into view when it arrives.
    useEffect(() => {
      if (!answer) return;
      const el = answerBox.current;
      if (!el || typeof el.scrollIntoView !== "function") return;
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }, [answer]);

    function stopAudio() {
      const current = audio.current;
      audio.current = null;
      current?.pause();
    }

    async function respond(
      intent: string,
      period = "selected",
      category = "",
      tamilAnswer = false,
    ): Promise<string> {
      let d = data;
      const opportunities = (src: InsightsData) =>
        (src.opportunities || []).slice(0, 3).map((c) => ({
          ...c,
          cut: Math.floor((c.paise * pct) / 100),
        }));
      let choices = opportunities(d);
      let label = "";

      if (period === "previous") {
        const [y, m] = month.split("-").map(Number);
        const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
        const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
        d = (
          await api<{ insights: InsightsData }>(
            "insights?" +
              new URLSearchParams({ accountId: scope, from: first, to: last }),
          )
        ).insights;
        choices = opportunities(d);
        label = first.slice(0, 7) + " · ";
      }

      const T = (en: string, t: string) => (tamilAnswer ? t : en);
      const cats = d.topCategories || [];
      const top = cats.find((c) => c.category !== "Other");
      let text = T(
        "Ask about spending, categories, your goal or ways to save.",
        "செலவு, சேமிப்பு அல்லது இலக்கு பற்றி கேளுங்கள்.",
      );

      if (intent === "goal") {
        try {
          const b = await api<{
            goals?: Record<string, { name: string; target: number; saved: number }>;
          }>("goals");
          const g = b.goals?.[scope];
          text = g
            ? T(
                `You have recorded ${money(g.saved)} in savings. Remaining: ${money(Math.max(0, g.target - g.saved))}.`,
                `சேமித்த தொகை ${money(g.saved)}. இன்னும் ${money(Math.max(0, g.target - g.saved))} தேவை.`,
              )
            : T("Set a goal first.", "முதலில் இலக்கை அமைக்கவும்.");
        } catch {
          text = T("Set a goal first.", "முதலில் இலக்கை அமைக்கவும்.");
        }
      } else if (!d.totalEligibleCount) {
        text = T(
          "No eligible payments for this period.",
          "இந்த காலத்தில் செலவுகள் இல்லை.",
        );
      } else if (intent === "total") {
        text =
          T("Net spending was ", "நிகர செலவு ") +
          money(d.summary.netSpendPaise) +
          ".";
      } else if (intent === "largest") {
        text = top
          ? T("Most spending went to ", "அதிக செலவு ") +
            top.category +
            " · " +
            money(top.paise) +
            "."
          : T(
              "Review merchants first.",
              "முதலில் கடைகளின் வகைகளைத் தேர்வு செய்யவும்.",
            );
      } else if (intent === "category") {
        const matches = cats.filter(
          (c) =>
            c.category === category ||
            (category === "Food" && c.category === "Dining"),
        );
        text = matches.length
          ? matches.map((c) => c.category + " · " + money(c.paise)).join(", ")
          : T(
              "No matching categorized payments.",
              "இந்த வகையில் பதிவுகள் இல்லை.",
            );
      } else if (intent === "saving") {
        text = choices.length
          ? T(
              `A ${pct}% cut could free up `,
              `செலவை ${pct}% குறைத்தால் சேமிக்கக்கூடிய தொகை `,
            ) +
            money(choices.reduce((n, c) => n + c.cut, 0)) +
            ". " +
            choices.map((c) => c.category + " " + money(c.cut)).join(", ")
          : T(
              "No repeated flexible spending qualifies yet. Review unresolved payments.",
              "கடைகளின் வகைகளை உறுதி செய்யவும்.",
            );
      } else if (intent === "recurring" || intent === "alerts") {
        const recurring = intent === "recurring";
        const items = (recurring ? d.recurring : d.alerts) || [];
        if (!items.length) {
          text = recurring
            ? T(
                "No possible recurring payments found.",
                "தொடர் செலவுகள் எதுவும் இல்லை.",
              )
            : T(
                "No unusual payments found.",
                "வழக்கத்திற்கு மாறான செலவுகள் இல்லை.",
              );
        } else {
          const total = money(items.reduce((n, r) => n + r.amount, 0));
          const details = items
            .map(
              (r) =>
                r.label +
                " · " +
                money(r.amount) +
                (recurring
                  ? ` (${r.count} ${T("months", "மாதங்கள்")})`
                  : ` (${r.date})`),
            )
            .join("; ");
          text =
            T(
              recurring ? "Possible recurring payments: " : "Unusual payments: ",
              recurring ? "தொடர் செலவுகள்: " : "வழக்கத்திற்கு மாறான செலவுகள்: ",
            ) +
            items.length +
            " · " +
            total +
            ". " +
            details;
        }
      } else if (intent === "trend") {
        const t = d.previousComparison;
        text = t.hasPrevious
          ? T("Previous period: ", "முந்தைய காலம் ") +
            money(t.previousNetPaise || 0) +
            T(". Change: ", ". மாற்றம் ") +
            money(d.summary.netSpendPaise - (t.previousNetPaise || 0))
          : T(
              "No previous period to compare.",
              "ஒப்பிட முந்தைய பதிவுகள் இல்லை.",
            );
      }

      return (
        label +
        text +
        (d.uncategorizedCount
          ? T(
              ` · ${d.uncategorizedCount} payments need review.`,
              ` · ${d.uncategorizedCount} பதிவுகள் சரிபார்க்கப்பட வேண்டும்.`,
            )
          : "")
      );
    }

    async function translateAnswer(text: string, language: AnswerLang) {
      const r = await api<{ transcript: string }>(
        "coach/translate",
        JSON.stringify({ text, lang: language, consent: true }),
      );
      const translated = (r.transcript || "").trim();
      if (!translated) throw new Error("Translation returned no text.");
      return translated;
    }

    async function speakAndPlay(text: string, language: AnswerLang) {
      phaseSet("speaking");
      const r = await api<{ transcript: string }>(
        "coach/speak",
        JSON.stringify({ text, lang: language, consent: true }),
      );
      const src = "data:audio/wav;base64," + r.transcript;
      audioSrcSet(src);
      stopAudio();
      const el = new Audio(src);
      audio.current = el;
      el.onended = () => {
        if (audio.current === el) phaseSet("idle");
      };
      try {
        await el.play();
        audioBlockedSet(false);
      } catch {
        audioBlockedSet(true);
        phaseSet("idle");
      }
    }

    async function ask(text: string, language: AnswerLang, autoSpeak: boolean) {
      const clean = text.trim();
      if (!clean || busy) return;
      errorSet("");
      stopAudio();
      audioSrcSet("");
      audioBlockedSet(false);
      setAnswer("");
      setEnglish("");
      setQuestion(clean);
      setTranscript(clean);
      setLang(language);
      busySet(true);
      phaseSet("thinking");
      try {
        const routed = await api<{ transcript: string }>(
          "coach",
          JSON.stringify({ text: clean, consent: true }),
        );
        const parsed = JSON.parse(routed.transcript) as Intent;
        const intents = ["total", "largest", "saving", "goal", "trend", "recurring", "alerts", "category", "unknown"];
        const intent = String(parsed.intent || "").toLowerCase().trim();
        const period = String(parsed.period || "").toLowerCase().includes("prev") ? "previous" : "selected";
        // English and Tamil answers are composed locally; other Indian languages
        // translate the computed English answer with sarvam-105b (figures checked server-side).
        const base = await respond(
          intents.includes(intent) ? intent : "unknown",
          period,
          String(parsed.category || "").trim(),
          language === "ta",
        );
        let shown = base;
        let spokenLang: AnswerLang = language;
        let fallbackError = "";
        if (language !== "en" && language !== "ta") {
          try {
            shown = await translateAnswer(base, language);
          } catch (e) {
            shown = base;
            spokenLang = "en";
            fallbackError =
              "Answer shown in English — " +
              readableError(e, "translation was unavailable.");
          }
        }
        setAnswer(shown);
        setAnswerLang(spokenLang);
        setEnglish(shown !== base ? base : "");
        if (fallbackError) errorSet(fallbackError);
        if (autoSpeak) {
          try {
            await speakAndPlay(shown, spokenLang);
          } catch (e) {
            phaseSet("idle");
            errorSet(
              "Answer computed, but voice playback failed: " +
                readableError(e, "Please try again."),
            );
          }
        } else {
          phaseSet("idle");
        }
      } catch (e) {
        phaseSet("idle");
        errorSet(readableError(e, "Please try again."));
      } finally {
        busySet(false);
      }
    }

    async function playAnswer() {
      if (!answer || busy || recording) return;
      errorSet("");
      if (audioSrc) {
        audioBlockedSet(false);
        stopAudio();
        const el = new Audio(audioSrc);
        audio.current = el;
        el.onended = () => {
          if (audio.current === el) phaseSet("idle");
        };
        phaseSet("speaking");
        try {
          await el.play();
        } catch {
          phaseSet("idle");
          audioBlockedSet(true);
        }
        return;
      }
      busySet(true);
      try {
        await speakAndPlay(answer, answerLang);
      } catch (e) {
        phaseSet("idle");
        errorSet(readableError(e, "Please try again."));
      } finally {
        busySet(false);
      }
    }

    function onHeard(text: string) {
      const clean = text.trim();
      if (!clean) {
        onVoiceError("No question heard. Please try again.");
        return;
      }
      // Voice questions pick the answer language from their script (Tamil, Hindi, Telugu, ...).
      void ask(clean, detectLanguage(clean, lang), true);
    }

    function onVoiceError(message: string) {
      stopAudio();
      busySet(false);
      phaseSet("idle");
      errorSet(message || "Could not hear that. Please try again.");
    }

    function toggleMic() {
      if (busy && !recording) return;
      errorSet("");
      if (recording) {
        record(onHeard, onVoiceError);
        return;
      }
      stopAudio();
      audioSrcSet("");
      audioBlockedSet(false);
      setAnswer("");
      setEnglish("");
      setTranscript("");
      phaseSet("listening");
      record(onHeard, onVoiceError);
    }

    useImperativeHandle(ref, () => ({ start: toggleMic }));

    const status =
      activePhase === "listening"
        ? L(
            "Listening… speak your question now",
            "கேட்கிறேன்… இப்போது பேசுங்கள்",
          )
        : activePhase === "thinking"
          ? L(
              "Thinking… understanding your question and checking your local figures",
              "யோசிக்கிறேன்… கேள்வியையும் உள்ளூர் கணக்கையும் பார்க்கிறேன்",
            )
          : activePhase === "speaking"
            ? L(
                "Speaking… the exact rupee figures are shown below",
                "பேசுகிறேன்… சரியான தொகை கீழே உள்ளது",
              )
            : answer
              ? L(
                  "Answer ready. Tap Listen to replay it, or ask another question.",
                  "பதில் தயார். மீண்டும் கேட்க Listen அழுத்துங்கள்.",
                )
              : L(
                  "Tap the mic and ask in any of 10 Indian languages or English — one tap listens, thinks and speaks.",
                  "மைக்கை அழுத்தி ஆங்கிலம் அல்லது தமிழில் கேளுங்கள் — ஒரே அழுத்தலில் கேட்டு, யோசித்து, பேசும்.",
                );

    const answerLabel = langMeta(answerLang);

    return (
      <section
        className="bento-card voiceCoach"
        aria-label="Talk to Undiyal"
        aria-busy={busy || recording}
        data-phase={activePhase}
        data-lang={lang}
      >
        <div className="voiceHero">
          <div className="voiceHero-copy">
            <span className="voiceEyebrow">
              <AudioLines size={15} /> Ask Undiyal · {account}
            </span>
            <h2>Talk to Undiyal</h2>
            <p>
              One tap to ask in English or any of 10 Indian languages. Undiyal
              hears you, works out the answer from your local ledger, then
              speaks it while the rupee figures stay on screen.
            </p>
            <div className="voicePrompts" aria-label="Suggested questions">
              {VOICE_PROMPTS.map((p) => (
                <button
                  key={p.text}
                  type="button"
                  className="voicePrompt"
                  disabled={busy || recording}
                  onClick={() => {
                    void ask(p.text, p.ta ? "ta" : lang, true);
                  }}
                >
                  {p.text}
                </button>
              ))}
            </div>
          </div>
          <div className="voiceHero-action">
            <button
              id="voice-mic"
              type="button"
              className="voiceMic"
              aria-pressed={recording}
              aria-label={
                recording ? "Stop recording and ask Undiyal" : "Talk to Undiyal"
              }
              disabled={busy && !recording}
              onClick={toggleMic}
            >
              {recording ? <Square size={20} /> : <Mic size={22} />}
              <span>
                {recording
                  ? "Stop & ask"
                  : busy
                    ? "Working…"
                    : "Talk to Undiyal"}
              </span>
            </button>
            <small>
              {L(
                "11 languages · one tap",
                "ஆங்கிலம் & தமிழ் · ஒரே அழுத்தல்",
              )}
            </small>
          </div>
        </div>

        <div className="voiceStatusRow">
          <div
            className={"voiceStatus voiceStatus--" + activePhase}
            role="status"
            aria-live="polite"
          >
            <span className="voiceDot" aria-hidden="true" />
            <span>{status}</span>
          </div>
          <label className="voiceLang">
            Answer language
            <select
              aria-label="Answer language"
              value={lang}
              disabled={busy || recording}
              onChange={(e) => {
                stopAudio();
                audioSrcSet("");
                audioBlockedSet(false);
                setAnswer("");
                setEnglish("");
                phaseSet("idle");
                setLang(e.target.value as AnswerLang);
              }}
            >
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {transcript && (
          <div className="voiceTranscript">
            <span>{L("You asked", "நீங்கள் கேட்டது")}</span>
            <strong>{transcript}</strong>
          </div>
        )}

        {answer && (
          <div
            className="voiceAnswer"
            role="status"
            aria-live="polite"
            ref={answerBox}
          >
            <div className="voiceAnswer-head">
              <strong>Undiyal</strong>
              <span className="badge">
                {answerLabel.label} ·{" "}
                {answerLang !== "en" && answerLang !== "ta"
                  ? "translated, figures kept"
                  : "local figures"}
              </span>
            </div>
            <p>{answer}</p>
            {answerEnglish && (
              <small className="voiceAnswer-original">
                English: {answerEnglish}
              </small>
            )}
            <div className="voiceAnswer-actions">
              <button
                type="button"
                className="btn-ghost"
                disabled={busy || recording || activePhase === "speaking"}
                onClick={() => void playAnswer()}
              >
                <Volume2 size={15} />
                {audioSrc ? L("Replay", "மீண்டும் கேட்க") : L("Listen", "கேட்க")}
              </button>
              {audioBlocked && audioSrc && (
                <small className="voiceBlocked">
                  {L(
                    "Autoplay was blocked — press play on the audio bar.",
                    "தானாக இயக்க முடியவில்லை — ஆடியோவில் play அழுத்துங்கள்.",
                  )}
                </small>
              )}
            </div>
            {audioBlocked && audioSrc && (
              <audio
                className="voiceAudio"
                controls
                src={audioSrc}
                onPlay={() => phaseSet("speaking")}
                onEnded={() => phaseSet("idle")}
              />
            )}
          </div>
        )}

        {error && (
          <p className="voiceError" role="alert">
            {error}
          </p>
        )}

        <form
          className="voiceAskForm"
          onSubmit={(e) => {
            e.preventDefault();
            const q = question.trim();
            if (!q || busy || recording) return;
            void ask(q, lang, false);
          }}
        >
          <input
            aria-label="Question"
            required
            maxLength={280}
            value={question}
            placeholder={L(
              "How much did I spend on food?",
              "உணவுக்கு எவ்வளவு செலவு செய்தேன்?",
            )}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" disabled={busy || recording || !question.trim()}>
            {busy
              ? "…"
              : L("Ask Sarvam", "Sarvam-இடம் கேட்க")}
          </button>
        </form>
        <small className="voicePrivacy">
          Speak sends audio to Sarvam <code>saaras:v4</code>. Prompt chips and Ask
          send your question to <code>sarvam-105b</code>; Undiyal computes the
          answer locally from your ledger. For Hindi, Bengali, Telugu, Gujarati,
          Kannada, Malayalam, Marathi, Punjabi and Odia, the computed English
          answer (including amounts) is translated by <code>sarvam-105b</code>.
          One-tap voice, prompt chips and Listen/Replay send the displayed answer,
          including amounts, to <code>bulbul:v3</code> for speech. No answer is
          stored.
        </small>
      </section>
    );
  },
);
