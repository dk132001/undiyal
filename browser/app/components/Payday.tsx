import { useMemo, useState } from "react";
import {
  type Cycle,
  estimate,
  windowFor,
  unpaidBefore,
  paise,
} from "../afford";
import { summarizeLedger } from "../finance";
import { paydayAllowance } from "../monthReview";
import { formatINR as money, type Row } from "./types";
import type { UpcomingBill } from "./BentoTelemetry";
import { memory } from "../browser";

export type Plan = {
  kind: Cycle;
  anchor: string;
  end: string;
  income: string;
  reserve: string;
};
export function readPlan(): Plan | null {
  try {
    return JSON.parse(memory.getItem("undiyal_payday") || "null");
  } catch {
    return null;
  }
}
export function Payday({
  today,
  rows,
  bills,
  monthly,
  daily,
  tamil,
  plan,
  save,
}: {
  today: string;
  rows: Row[];
  bills: UpcomingBill[];
  monthly: number;
  daily: number;
  tamil: boolean;
  plan: Plan | null;
  save: (p: Plan | null) => void;
}) {
  const tx = (a: string, b: string) => (tamil ? b : a);
  const date = (s: string) =>
    new Date(s).toLocaleDateString(tamil ? "ta-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const initial = (kind: Cycle): Plan => {
    const income = kind === "monthly" ? monthly : kind === "daily" ? daily : 0;
    return {
      kind,
      anchor: "",
      end: "",
      income: income ? String(income / 100) : "",
      reserve: "0",
    };
  };
  const [draft, set] = useState<Plan | null>(null);
  const [price, buy] = useState("");
  const p = draft || plan || initial("monthly");
  const period = windowFor(p.kind, today, p.anchor, p.end);
  const totals = useMemo(
    () =>
      period
        ? summarizeLedger(rows, [], "all", period.start, today)
        : null,
    [rows, period?.start, today],
  );
  const summary = totals?.summary;
  const spent = summary?.netSpendPaise ?? 0;
  const spentToday = totals?.daily[today] ?? 0;
  const billsDue = period ? unpaidBefore(bills, period.next) : 0;
  const result = period
    ? estimate(p.income, p.reserve, spent, billsDue, period.days)
    : null;
  const cost = paise(price);
  const pace = period && result ? paydayAllowance(result.room, spentToday, period.days) : null;
  const purchase = period && result && cost ? paydayAllowance(result.room, spentToday, period.days,cost) : null;
  const due = useMemo(()=>period ? bills.filter(b=>!b.paid && b.dueDate<period.next)
    .sort((a,b)=>a.dueDate.localeCompare(b.dueDate)) : [],[bills,period?.next]);
  const line = (label: string, n: number) => (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <span>{label}</span>
      <strong>{money(n)}</strong>
    </div>
  );
  return (
    <section
      className="bento-card payday"
      aria-label="Payday planner"
      style={{ display: "grid", gap: 12, minWidth: 0 }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <h2 style={{ fontSize: "1.1rem" }}>
          {tx("Until payday", "சம்பள நாள் வரை")}
        </h2>
        {!draft && (
          <button onClick={() => set(p)}>
            {plan
              ? tx("Edit plan", "மாற்று")
              : tx("Plan my spending", "திட்டமிடு")}
          </button>
        )}
      </div>
      {draft && (
        <div className="labGrid">
          <label>
            {tx("Pay schedule", "வருமான முறை")}
            <select
              value={p.kind}
              onChange={(e) => set(initial(e.target.value as Cycle))}
            >
              <option value="monthly">{tx("Monthly", "மாதம்")}</option>
              <option value="weekly">{tx("Weekly", "வாரம்")}</option>
              <option value="daily">{tx("Daily", "தினமும்")}</option>
              <option value="irregular">{tx("Irregular", "மாறுபடும்")}</option>
            </select>
          </label>
          {p.kind !== "daily" && (
            <label>
              {p.kind === "monthly"
                ? tx("Payday (1–31)", "சம்பள தேதி (1–31)")
                : tx("Last payday", "கடைசி சம்பள நாள்")}
              <input
                type={p.kind === "monthly" ? "number" : "date"}
                min={p.kind === "monthly" ? 1 : undefined}
                max={p.kind === "monthly" ? 31 : today}
                value={p.anchor}
                onChange={(e) => set({ ...p, anchor: e.target.value })}
              />
            </label>
          )}
          {p.kind === "irregular" && (
            <label>
              {tx("Next expected payday", "அடுத்த சம்பள நாள்")}
              <input
                type="date"
                min={today}
                value={p.end}
                onChange={(e) => set({ ...p, end: e.target.value })}
              />
            </label>
          )}
          <label>
            {tx("Income this cycle (₹)", "இந்த கால வருமானம் (₹)")}
            <input
              inputMode="decimal"
              value={p.income}
              onChange={(e) => set({ ...p, income: e.target.value })}
            />
          </label>
          <label>
            {tx("Savings to protect (₹)", "சேமிப்பு (₹)")}
            <input
              inputMode="decimal"
              value={p.reserve}
              onChange={(e) => set({ ...p, reserve: e.target.value })}
            />
          </label>
        </div>
      )}
      {period && result && summary && pace ? (
        <>
          <small>
            {date(period.start)} → {date(period.next)} ·{" "}
            {tx("All accounts", "அனைத்து கணக்குகள்")}
          </small>
          <div role="status">
            <strong style={{ fontSize: "1.35rem" }}>
              {money(Math.abs(result.room))}{" "}
              {result.room < 0 ? tx("short", "பற்றாக்குறை") : tx("left", "மீதம்")}
            </strong>
            {line(tx("Today's allowance", "இன்றைய வரம்பு"),pace.allowance)}
            {line(tx("Spent today", "இன்றைய செலவு"),spentToday)}
            {line(tx("Left to spend today", "இன்று செலவிட மீதம்"),pace.todayLeft)}
            {pace.tomorrow!==null && line(tx("Per day from tomorrow", "நாளை முதல் தினமும்"),pace.tomorrow)}
            <small>{period.days} {tx("days including today. This sets aside equal daily shares and deducts today’s spending once.", "நாட்கள், இன்று உட்பட. ஒவ்வொரு நாளுக்கும் சமமாகப் பிரித்து, இன்றைய செலவு ஒருமுறை கழிக்கப்பட்டது.")}</small>
          </div>
          <details>
            <summary>{tx("How this is calculated", "கணக்கீடு")}</summary>
            {line(tx("Planned income", "திட்டமிட்ட வருமானம்"), paise(p.income)!)}
            {line(tx("Confirmed spending", "உறுதிப்படுத்திய செலவு"), -spent)}
            {line(
              tx("Unpaid before payday, including overdue", "செலுத்த வேண்டியவை"),
              -billsDue,
            )}
            {line(tx("Savings reserve", "சேமிப்பு"), -paise(p.reserve)!)}
            {due.length>0&&<ul>{due.map(b=><li key={b.id}>{b.title} · {date(b.dueDate)} · {money(b.paise)}
              {b.dueDate<today&&tx(" · Overdue"," · தேதி கடந்தது")}</li>)}</ul>}
            <small>
              {tx(
                "Uses spending through today and bills marked unpaid. Excludes the next payday. Check for missing entries and already paid bills. Monthly limits are separate.",
                "இன்று வரை உள்ள செலவுகள் மட்டும். கட்டிய பில்களை சரிபார்க்கவும். மாத வரம்பு தனியாக உள்ளது.",
              )}
            </small>
          </details>
          <small>
            {tx(
              "Forecast only. Check your balance before spending.",
              "இது கணிப்பு மட்டுமே. வங்கி இருப்பை சரிபார்க்கவும்.",
            )}
          </small>
          {!draft && (
            <details>
              <summary>
                {tx("Can I afford a purchase?", "வாங்க முடியுமா?")}
              </summary>
              <label>
                {tx("Purchase price (₹)", "விலை (₹)")}
                <input
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => buy(e.target.value)}
                />
              </label>
              {price &&
                (purchase
                  ? <div role="status">{line(
                      tx("After purchase", "வாங்கிய பிறகு"),
                      result.room - cost,
                    )}
                    {purchase.shortfall>0
                      ? line(tx("Shortfall before payday","சம்பள நாள் வரை பற்றாக்குறை"),purchase.shortfall)
                      : <>
                        {line(tx("Left today after purchase","வாங்கிய பின் இன்று மீதம்"),purchase.todayLeft)}
                        {purchase.tomorrow!==null&&line(tx("Per day from tomorrow","நாளை முதல் தினமும்"),purchase.tomorrow)}
                      </>}
                    </div>
                  : tx("Enter a positive amount.", "சரியான தொகையை உள்ளிடவும்."))}
            </details>
          )}
        </>
      ) : (
        <small>
          {plan || draft
            ? tx(
                "Check payday dates, income and savings. The next payday must be after today.",
                "தேதிகள், வருமானம், சேமிப்பை சரிபார்க்கவும்.",
              )
            : tx(
                "See what’s left after bills and savings.",
                "பில்கள் மற்றும் சேமிப்புக்குப் பிறகு மீதம் உள்ளதைப் பாருங்கள்.",
              )}
        </small>
      )}
      {draft && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            disabled={!result}
            className="primary"
            onClick={() => {
              save(p);
              set(null);
              buy("");
            }}
          >
            {tx("Save plan", "சேமி")}
          </button>
          <button onClick={() => set(null)}>{tx("Cancel", "ரத்து")}</button>
          {plan && (
            <button
              onClick={() => {
                save(null);
                set(null);
                buy("");
              }}
            >
              {tx("Remove plan", "திட்டத்தை நீக்கு")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
