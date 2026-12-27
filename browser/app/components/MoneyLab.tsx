import { useState, useEffect } from "react";
import { askService } from "../browser";
import { TALK_LANG_LABELS } from "../i18n";
import { formatINR as money, type Row } from "./types";
import { check } from "../afford";
import { summarizeLedger } from "../finance";
import { BookOpen, Calculator, Sprout } from "lucide-react";

function endOfMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym + "-31";
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, "0")}`;
}

export function PrismPick({
  name,
  categories,
  choose,
}: {
  name: string;
  categories: string[];
  choose: (v: string) => void;
}) {
  const [hint, set] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [result, show] = useState<{ label: string; confidence: number } | null>(
    null,
  );
  async function run() {
    wait(true);
    fail("");
    show(null);
    try {
      if (!/^[\p{L}\p{M} &'-]{3,64}$/u.test(hint.trim()))
        throw Error("Use a short description without numbers or identifiers.");
      const options = [...new Set([...categories, "Other"])].slice(0, 250);
      const criteria = Object.fromEntries(options.map((c, i) => ["c" + i, c]));
      const res = await askService<{ choice: string; confidence: number }>(
        "prism",
        { hint: hint.trim(), criteria },
      );
      if (
        !Object.hasOwn(criteria, res.choice) ||
        res.confidence < 0 ||
        res.confidence > 1
      )
        throw Error("Please choose manually.");
      show({ label: criteria[res.choice], confidence: res.confidence });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="prism">
      <summary>Suggest with Prism</summary>
      <small>
        For {name}, describe the purchase without names or IDs. Only this hint
        and category labels (including custom ones) are sent to Sarvam AI for
        this suggestion.
      </small>
      <input
        aria-label="Purchase hint"
        maxLength={64}
        placeholder="e.g. fresh fruit and vegetables"
        value={hint}
        disabled={busy}
        onChange={(e) => {
          set(e.target.value);
          show(null);
        }}
      />
      <button type="button" disabled={busy || !hint.trim()} onClick={run}>
        {busy ? "Checking…" : "Ask Prism"}
      </button>
      {result && (
        <div role="status">
          <strong>
            {result.label} · {Math.round(result.confidence * 100)}% confidence
          </strong>{" "}
          {result.label === "Other" || result.confidence < 0.6 ? (
            "Choose manually."
          ) : (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => choose(result.label)}
            >
              Use suggestion
            </button>
          )}
        </div>
      )}
      {error && <small role="alert">{error}</small>}
    </details>
  );
}

const ideas = [
  [
    "Small repeats make big totals.",
    "Pick one optional expense you could skip each week.",
  ],
  [
    "Give tomorrow a place in today’s budget.",
    "Try setting aside the cost of one delivery each week.",
  ],
  [
    "A pause is free.",
    "Wait a day before buying a nice-to-have. If you skip it, move that money to your goal.",
  ],
];
const library = [
  [
    "SEBI · Money basics",
    "Set a savings goal and create a monthly budget.",
    "https://investor.sebi.gov.in/moneymatters-budandfinangoal.html",
  ],
  [
    "SEBI · Mutual funds for beginners",
    "Learn about fund types and risk before comparing returns.",
    "https://investor.sebi.gov.in/pdf/reference-material/ppt/Mutual-Fund-for-Beginners.pdf",
  ],
  [
    "Let’s Talk Money",
    "Monika Halan · Organising your money in India.",
    "https://www.monikahalan.com/",
  ],
  [
    "The Psychology of Money",
    "Morgan Housel · How behaviour shapes money decisions.",
    "https://www.harriman-house.com/authors/morgan-housel/the-psychology-of-money/9780857197689",
  ],
];
export function MoneyLab({
  month,
  rows,
  limit,
  income, reserve="0", unpaid=0,
  language,
}: {
  month: string;
  rows: Row[];
  limit: number;
  income: number; reserve?:string; unpaid?:number;
  language: string;
}) {
  const [tab, open] = useState(-1),
    [price, buy] = useState(""),
    [pay, earn] = useState(income ? String(income / 100) : ""),
    [goal, save] = useState(reserve),
    [bills, owe] = useState(String(unpaid/100));
  const [index, next] = useState(0),
    [weekly, adjust] = useState(100),
    [lang, languageTo] = useState(language === "en" ? "ta" : language);
  const [translation, translated] = useState({ source: "", value: "" }),
    [busy, wait] = useState(false);
  useEffect(() => earn(income ? String(income / 100) : ""), [income]);
  const spent = summarizeLedger(
    rows,
    [],
    "all",
    `${month}-01`,
    endOfMonth(month),
  ).summary.netSpendPaise;
  const result = check(price, pay, goal, bills, limit, spent);
  const answer = result
    ? result.after < 0
      ? "This purchase exceeds the remaining spending plan. Try a lower price or wait."
      : "This purchase fits your spending plan after the bills and savings you entered."
    : "";
  const phrase = tab === 1 ? ideas[index].join(" ") : answer;
  async function translate() {
    wait(true);
    try {
      const r = await askService<{ text: string }>("mayura", {
        text: phrase,
        lang: lang === "od" ? "or" : lang,
      });
      translated({ source: phrase + lang, value: r.text });
    } catch (e) {
      translated({ source: phrase + lang, value: (e as Error).message });
    } finally {
      wait(false);
    }
  }
  function field(label: string, value: string, change: (v: string) => void) {
    return (
      <label>
        {label}
        <input
          placeholder="₹"
          inputMode="decimal"
          maxLength={18}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
    );
  }
  return (
    <section className="moneyLab" aria-label="Savings tools">
      <div className="labNav">
        {["Can I buy it?", "Saving challenge", "Learn to invest"].map(
          (s, i) => {
            const Icon = [Calculator, Sprout, BookOpen][i];
            return (
              <button
                key={s}
                type="button"
                aria-expanded={tab === i}
                onClick={() => open(tab === i ? -1 : i)}
              >
                <Icon size={18} aria-hidden="true" />
                {s}
              </button>
            );
          },
        )}
      </div>
      {tab === 0 && (
        <div className="labContent">
          <small>
            {month} · All accounts · Spent {money(spent)} · Monthly limit{" "}
            {limit ? money(limit) : "unset"}
          </small>
          <h2>What would be left after this purchase?</h2>
          <div className="labGrid">
            {field("Price (₹)", price, buy)}
            {field("Monthly income (₹)", pay, earn)}
            {field("Savings to protect (₹)", goal, save)}
            {field("Unpaid bills (₹)", bills, owe)}
          </div>
          {result ? (
            <div
              className="labAnswer"
              data-over={result.after < 0}
              role="status"
            >
              <strong>
                {result.after < 0 ? "Short by " : "Left after purchase "}
                {money(Math.abs(result.after))}
              </strong>
              <div>{answer}</div>
              <small>Available before purchase {money(result.room)}</small>
            </div>
          ) : (
            <p>
              Enter a positive price and your planned monthly income. Use up to
              two decimals. Indian commas are welcome, e.g. 1,25,000.50.
            </p>
          )}
          <small>
            Uses the lower of your monthly limit and income minus planned
            savings, then subtracts confirmed spending and unpaid bills.
            Transfers, cash withdrawals, investments and card bill payments are
            excluded, and matched refunds reduce spending. Check for missing
            expenses. This estimate doesn’t check your bank balance or record a
            purchase.
          </small>
        </div>
      )}
      {tab === 1 && (
        <div className="labContent">
          <h2>{ideas[index][0]}</h2>
          <p>{ideas[index][1]}</p>
          <label>
            Set aside {money(weekly * 100)} a week
            <input
              type="range"
              aria-label="Weekly amount to set aside in rupees"
              min="25"
              max="2000"
              step="25"
              value={weekly}
              onChange={(e) => adjust(Number(e.target.value))}
            />
          </label>
          <div className="labAnswer">
            <strong>{money(weekly * 5200)} in 52 weeks</strong> ·{" "}
            {money(weekly * 400)} in four weeks, before interest
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => next((index + 1) % ideas.length)}
          >
            Next idea →
          </button>
        </div>
      )}
      {tab === 2 && (
        <div className="labContent">
          <h2>Start with a goal and a time horizon</h2>
          <p>
            Learn how risk, fees and access to cash affect your choices. Returns
            can vary. These are educational resources.
          </p>
          <div className="labGrid">
            {library.map(([title, description, url]) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                <b>{title} ↗</b>
                <small>{description}</small>
              </a>
            ))}
          </div>
        </div>
      )}
      {(tab === 0 || tab === 1) && phrase && (
        <div className="labTranslation">
          <select
            aria-label="Translation language"
            value={lang}
            onChange={(e) => languageTo(e.target.value)}
          >
            {Object.entries(TALK_LANG_LABELS)
              .filter(([k]) => k !== "en")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
          <button type="button" disabled={busy} onClick={translate}>
            {busy ? "Translating…" : "Translate with Sarvam AI"}
          </button>
          <small>
            Only the English advice is sent to Sarvam AI for translation.
            Amounts stay here.
          </small>
          {translation.source === phrase + lang && (
            <p role="status">{translation.value}</p>
          )}
        </div>
      )}
    </section>
  );
}
