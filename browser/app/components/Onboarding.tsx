"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  Compass,
  Landmark,
  ShieldCheck,
  Upload,
  Wallet,
} from "lucide-react";
import {
  EXTRA_TALK_LANGS,
  TALK_LANG_LABELS,
  UI_LANGS,
  makeT,
  type TalkLang,
  type UiLang,
} from "../i18n";
import {
  BUFFER_PCT,
  SAVINGS_PCT,
  SPEND_PCT,
  dailyIncomePaise,
  monthlyIncomePaise,
  rupeesToPaise,
  suggestedBudgetPaise,
  type AddMethod,
  type IncomeCycle,
  type Setup,
  type SetupAccount,
} from "../setup";
import { formatINR } from "./types";

export type SetupPayload = Setup & {
  applyBudget: boolean;
  budgetPaise: number;
  replaceAccounts: boolean;
  accounts: SetupAccount[];
};

type Kind = "bank" | "cash" | "wallet";
type MoneyRow = { selected: boolean; name: string; balance: string };

const EMPTY_MONEY: Record<Kind, MoneyRow> = {
  bank: { selected: false, name: "", balance: "" },
  cash: { selected: false, name: "", balance: "" },
  wallet: { selected: false, name: "", balance: "" },
};

export function Onboarding({
  initial,
  onComplete,
}: {
  initial: Setup;
  onComplete: (payload: SetupPayload) => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [language, setLanguage] = useState<UiLang>(initial.language);
  const [talkLang, setTalkLang] = useState<TalkLang>(initial.talkLang);
  const t = makeT(language);
  const [money, setMoney] = useState<Record<Kind, MoneyRow>>(EMPTY_MONEY);
  const [skippedMoney, setSkippedMoney] = useState(false);
  const [cycle, setCycle] = useState<IncomeCycle>(initial.incomeCycle);
  const [amount, setAmount] = useState(
    initial.incomePaise > 0 ? String(initial.incomePaise / 100) : "",
  );
  const [payDays, setPayDays] = useState(String(initial.payDays || 30));
  const [useBudget, setUseBudget] = useState(false);
  const [method, setMethod] = useState<AddMethod>(initial.addMethod || "tour");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const total = 4;
  const amountPaise = rupeesToPaise(amount);
  const days = Number(payDays);
  const validDays = Number.isInteger(days) && days >= 1 && days <= 31 ? days : 30;
  const monthly = monthlyIncomePaise({
    incomeCycle: cycle,
    incomePaise: amountPaise,
    payDays: validDays,
  });
  const suggested = suggestedBudgetPaise(monthly);
  const perDay = dailyIncomePaise(
    { incomeCycle: cycle, incomePaise: amountPaise, payDays: validDays },
    new Date().toISOString().slice(0,7),
  );
  const selectedKinds = (["bank", "cash", "wallet"] as Kind[]).filter(
    (k) => money[k].selected,
  );

  const kindLabel: Record<Kind, string> = {
    bank: t("onboard.bank"),
    cash: t("onboard.cash"),
    wallet: t("onboard.wallet"),
  };
  const kindIcon: Record<Kind, typeof Landmark> = {
    bank: Landmark,
    cash: Banknote,
    wallet: Wallet,
  };

  function toggleKind(kind: Kind) {
    setSkippedMoney(false);
    setMoney((old) => ({
      ...old,
      [kind]: { ...old[kind], selected: !old[kind].selected },
    }));
    setError("");
  }

  function validateStep(): string {
    if (step === 1 && !skippedMoney) {
      for (const k of selectedKinds) {
        if (!money[k].name.trim()) return t("onboard.errAccountName");
        const bal = money[k].balance.trim();
        if (bal && (!Number.isFinite(Number(bal)) || Number(bal) < 0))
          return t("onboard.errBalance");
      }
    }
    if (step === 2) {
      if (amount.trim() && amountPaise <= 0) return t("onboard.errIncome");
      if (!Number.isInteger(days) || days < 1 || days > 31)
        return t("onboard.errPayDays");
    }
    return "";
  }

  function next() {
    const msg = validateStep();
    if (msg) {
      setError(msg);
      return;
    }
    setError("");
    setStep((s) => Math.min(total - 1, s + 1));
  }

  async function finish() {
    const msg = validateStep();
    if (msg) {
      setError(msg);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const accountsPayload: SetupAccount[] = skippedMoney
        ? []
        : selectedKinds.map((k) => {
            const bal = money[k].balance.trim();
            return {
              name: money[k].name.trim(),
              hasOpening: bal !== "",
              openingPaise: bal ? Math.round(Number(bal) * 100) : 0,
            };
          });
      await onComplete({
        onboarded: true,
        language,
        talkLang,
        incomeCycle: cycle,
        incomePaise: amountPaise,
        payDays: validDays,
        addMethod: method,
        tourDone: false,
        applyBudget: useBudget && suggested > 0 && amountPaise > 0,
        budgetPaise: suggested,
        replaceAccounts: accountsPayload.length > 0,
        accounts: accountsPayload,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save setup.");
      setSaving(false);
    }
  }

  return (
    <main className="onboard-shell">
      <section className="onboard-card" aria-labelledby="onboard-title">
        <a href="/undiyal/?try=1" style={{display:"block",marginBottom:18,padding:14,textAlign:"center",fontWeight:700,color:"white",background:"#10624f",borderRadius:12}}>Try Undiyal with fictional payments · No API key required →</a><div className="onboard-progress" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={i <= step ? "is-on" : ""} />
          ))}
        </div>
        <div className="onboard-meta">
          <span className="badge">{t("onboard.kicker")}</span>
          <span className="onboard-step mono">{t("common.step", { n: step + 1, total })}</span>
        </div>

        {step === 0 ? (
          <div className="onboard-step-body">
            <h1 id="onboard-title" className="onboard-title">
              {t("onboard.title")}
            </h1>
            <p className="hero-sub">{t("onboard.sub")}</p>
            <h2 className="onboard-q">{t("onboard.langTitle")}</h2>
            <p className="onboard-hint">{t("onboard.langSub")}</p>
            <div className="onboard-lang-grid" role="group" aria-label={t("onboard.langTitle")}>
              {UI_LANGS.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  className="onboard-choice"
                  aria-pressed={language === l.code && talkLang === l.code}
                  onClick={() => {
                    setLanguage(l.code);
                    setTalkLang(l.code);
                  }}
                >
                  <strong>{l.label}</strong>
                  <small>{l.english}</small>
                </button>
              ))}
            </div>
            <div className="onboard-extra">
              <strong>{t("onboard.langExtra")}</strong>
              <p className="onboard-hint">{t("onboard.langExtraSub")}</p>
              <div className="inline-row" role="group" aria-label={t("onboard.langExtra")}>
                {EXTRA_TALK_LANGS.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    className="btn-pill"
                    aria-pressed={talkLang === l.code}
                    onClick={() => setTalkLang(l.code)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              {talkLang !== language ? (
                <small className="onboard-hint">
                  {`${TALK_LANG_LABELS[talkLang]} · Talk to Undiyal`}
                </small>
              ) : null}
            </div>
            <p className="onboard-note">
              <ShieldCheck size={15} aria-hidden="true" /> {t("onboard.emptyLedger")}
            </p>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="onboard-step-body">
            <h2 className="onboard-title">{t("onboard.moneyTitle")}</h2>
            <p className="hero-sub">{t("onboard.moneySub")}</p>
            <div className="onboard-money-list">
              {(["bank", "cash", "wallet"] as Kind[]).map((k) => {
                const Icon = kindIcon[k];
                const row = money[k];
                return (
                  <div
                    key={k}
                    className={`onboard-money ${row.selected ? "is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="onboard-money-head"
                      aria-pressed={row.selected}
                      onClick={() => toggleKind(k)}
                    >
                      <span className="onboard-money-icon">
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      <span>
                        <strong>{kindLabel[k]}</strong>
                        <small>
                          {row.selected
                            ? t("common.optional")
                            : t("onboard.currentBalance")}
                        </small>
                      </span>
                      <span className="onboard-check" aria-hidden="true">
                        {row.selected ? <Check size={15} /> : null}
                      </span>
                    </button>
                    {row.selected ? (
                      <div className="onboard-money-fields">
                        <label>
                          <span>{t("onboard.accountName")}</span>
                          <input
                            value={row.name}
                            placeholder={
                              k === "bank"
                                ? "e.g. HDFC Bank"
                                : k === "cash"
                                  ? "Cash"
                                  : "e.g. PhonePe Wallet"
                            }
                            onChange={(e) =>
                              setMoney((old) => ({
                                ...old,
                                [k]: { ...old[k], name: e.target.value },
                              }))
                            }
                          />
                        </label>
                        <label>
                          <span>{t("onboard.currentBalance")}</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={row.balance}
                            placeholder={t("onboard.balancePlaceholder")}
                            onChange={(e) =>
                              setMoney((old) => ({
                                ...old,
                                [k]: { ...old[k], balance: e.target.value },
                              }))
                            }
                          />
                        </label>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-pressed={skippedMoney}
              onClick={() => {
                setSkippedMoney(true);
                setMoney(EMPTY_MONEY);
                setError("");
              }}
            >
              {t("onboard.moneySkip")}
            </button>
            {skippedMoney ? <p className="onboard-hint">{t("onboard.addManualTip")}</p> : null}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="onboard-step-body">
            <h2 className="onboard-title">{t("onboard.incomeTitle")}</h2>
            <p className="hero-sub">{t("onboard.incomeSub")}</p>
            <div className="inline-row" role="group" aria-label={t("onboard.incomeTitle")}>
              {(["daily", "monthly"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="btn-pill"
                  aria-pressed={cycle === c}
                  onClick={() => setCycle(c)}
                >
                  {c === "daily" ? t("onboard.daily") : t("onboard.monthly")}
                </button>
              ))}
            </div>
            <div className="onboard-field-grid">
              <label className="onboard-field">
                <span>
                  {cycle === "daily"
                    ? t("onboard.dailySalary")
                    : t("onboard.monthlySalary")}
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={amount}
                  placeholder={t("onboard.salaryPlaceholder")}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setError("");
                  }}
                />
              </label>
              <label className="onboard-field">
                <span>{t("onboard.payDays")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  step="1"
                  value={payDays}
                  onChange={(e) => {
                    setPayDays(e.target.value);
                    setError("");
                  }}
                />
              </label>
            </div>
            {amountPaise > 0 ? (
              <div className="onboard-plan" aria-live="polite">
                <div className="onboard-plan-row">
                  <span>{t("onboard.monthlyIncome")}</span>
                  <strong className="tabular-amount">{formatINR(monthly)}</strong>
                </div>
                <div className="onboard-plan-row">
                  <span>{t("plan.dailyIncome")}</span>
                  <strong className="tabular-amount">{formatINR(perDay)}</strong>
                </div>
                <div className="onboard-split" aria-label={t("onboard.suggestionTitle")}>
                  <span className="onboard-split-spend">
                    {t("onboard.spend")} · {formatINR((monthly * SPEND_PCT) / 100)}
                  </span>
                  <span className="onboard-split-save">
                    {t("onboard.save")} · {formatINR((monthly * SAVINGS_PCT) / 100)}
                  </span>
                  <span className="onboard-split-buffer">
                    {t("onboard.buffer")} · {formatINR((monthly * BUFFER_PCT) / 100)}
                  </span>
                </div>
                <div className="onboard-plan-row">
                  <span>{t("onboard.suggestedLimit")}</span>
                  <strong className="tabular-amount">{formatINR(suggested)}</strong>
                </div>
                <label className="check-lbl">
                  <input
                    type="checkbox"
                    checked={useBudget}
                    onChange={(e) => setUseBudget(e.target.checked)}
                  />
                  {t("onboard.useBudget")}
                </label>
              </div>
            ) : (
              <p className="onboard-hint">{t("onboard.incomeEmpty")}</p>
            )}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="onboard-step-body">
            <h2 className="onboard-title">{t("onboard.addTitle")}</h2>
            <p className="hero-sub">{t("onboard.addSub")}</p>
            <div className="onboard-method-list" role="group" aria-label={t("onboard.addTitle")}>
              {(
                [
                  ["import", t("onboard.addImport"), t("onboard.addImportTip"), Upload],
                  ["manual", t("onboard.addManual"), t("onboard.addManualTip"), Banknote],
                  ["tour", t("onboard.addTour"), t("onboard.addTourTip"), Compass],
                ] as const
              ).map(([value, title, tip, Icon]) => (
                <button
                  key={value}
                  type="button"
                  className="onboard-method"
                  aria-pressed={method === value}
                  onClick={() => setMethod(value)}
                >
                  <span className="onboard-money-icon">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{title}</strong>
                    <small>{tip}</small>
                  </span>
                  <span className="onboard-check" aria-hidden="true">
                    {method === value ? <Check size={15} /> : null}
                  </span>
                </button>
              ))}
            </div>
            <p className="onboard-note">
              <ShieldCheck size={15} aria-hidden="true" /> {t("onboard.emptyLedger")}
            </p>
          </div>
        ) : null}

        {error ? (
          <div className="badge badge-err" role="alert">
            {error}
          </div>
        ) : null}

        <div className="onboard-nav">
          {step > 0 ? (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setError("");
                setStep((s) => Math.max(0, s - 1));
              }}
              disabled={saving}
            >
              <ArrowLeft size={15} /> {t("common.back")}
            </button>
          ) : (
            <span />
          )}
          {step < total - 1 ? (
            <button type="button" onClick={next}>
              {t("common.next")} <ArrowRight size={15} />
            </button>
          ) : (
            <button type="button" onClick={() => void finish()} disabled={saving}>
              <Check size={15} /> {saving ? t("onboard.saving") : t("onboard.finish")}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
