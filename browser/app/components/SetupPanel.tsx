"use client";

import { useState } from "react";
import { Compass, RotateCcw, Save, TriangleAlert } from "lucide-react";
import {
  EXTRA_TALK_LANGS,
  TALK_LANG_LABELS,
  UI_LANGS,
  type TalkLang,
  type TFn,
  type UiLang,
} from "../i18n";
import {
  monthlyIncomePaise,
  rupeesToPaise,
  suggestedBudgetPaise,
  type AddMethod,
  type IncomeCycle,
  type Setup,
} from "../setup";
import { formatINR } from "./types";

export type SetupSavePayload = Setup & {
  applyBudget: boolean;
  budgetPaise: number;
};

export function SetupPanel({
  setup,
  t,
  busy,
  overallBudget,
  onExport,
  onSave,
  onReset,
  onTakeTour,
}: {
  overallBudget: number;
  setup: Setup;
  t: TFn;
  busy: boolean;
  onExport:(pass:string)=>Promise<string>;
  onSave: (payload: SetupSavePayload) => Promise<void> | void;
  onReset: () => Promise<void> | void;
  onTakeTour: () => void;
}) {
  const [confirm,showConfirm]=useState(false);
  const [pass,password]=useState("");
  const [language, setLanguage] = useState<UiLang>(setup.language);
  const [talkLang, setTalkLang] = useState<TalkLang>(setup.talkLang);
  const [cycle, setCycle] = useState<IncomeCycle>(setup.incomeCycle);
  const [amount, setAmount] = useState(
    setup.incomePaise > 0 ? String(setup.incomePaise / 100) : "",
  );
  const [payDays, setPayDays] = useState(String(setup.payDays || 30));
  const [method, setMethod] = useState<AddMethod>(setup.addMethod);
  const [applyBudget, setApplyBudget] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const amountPaise = rupeesToPaise(amount);
  const days = Number(payDays);
  const daysOk = Number.isInteger(days) && days >= 1 && days <= 31;
  const monthly = monthlyIncomePaise({
    incomeCycle: cycle,
    incomePaise: amountPaise,
    payDays: daysOk ? days : 30,
  });
  const customLimit = overallBudget > 0 && overallBudget !== suggestedBudgetPaise(monthlyIncomePaise(setup));
  const suggested = suggestedBudgetPaise(monthly);

  async function save() {
    setSaved(false);
    if (amount.trim() && amountPaise <= 0) {
      setError(t("onboard.errIncome"));
      return;
    }
    if (!daysOk) {
      setError(t("onboard.errPayDays"));
      return;
    }
    setError("");
    try {
      await onSave({
        onboarded: true,
        language,
        talkLang,
        incomeCycle: cycle,
        incomePaise: amountPaise,
        payDays: days,
        addMethod: method,
        tourDone: setup.tourDone,
        applyBudget: !customLimit && applyBudget && suggested > 0,
        budgetPaise: suggested,
      });
      setApplyBudget(false);setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save setup.");
    }
  }

  return (
    <div className="tools-section" role="tabpanel" aria-label={t("setup.heading")}>
      <div className="tools-card stack">
        <b>{t("setup.heading")}</b>
        <small style={{ color: "var(--ink-muted)" }}>{t("setup.note")}</small>
        <div className="onboard-field-grid">
          <label className="onboard-field">
            <span>{t("setup.language")}</span>
            <select
              value={language}
              onChange={(e) => {
                const next = e.target.value as UiLang;
                setLanguage(next);
                if (talkLang === setup.language || UI_LANGS.some((l) => l.code === talkLang)) {
                  setTalkLang(next);
                }
              }}
            >
              {UI_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} · {l.english}
                </option>
              ))}
            </select>
          </label>
          <label className="onboard-field">
            <span>{t("setup.talk")}</span>
            <select
              value={talkLang}
              onChange={(e) => setTalkLang(e.target.value as TalkLang)}
            >
              {UI_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {TALK_LANG_LABELS[l.code as TalkLang]}
                </option>
              ))}
              {EXTRA_TALK_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} · {l.english}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="inline-row" role="group" aria-label={t("setup.cycle")}>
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
            <span>{t("setup.income")}</span>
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
                setSaved(false);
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
              onChange={(e) => setPayDays(e.target.value)}
            />
          </label>
        </div>
        {amountPaise > 0 ? (
          <small style={{ color: "var(--ink-secondary)" }}>
            {t("onboard.monthlyIncome")}: {formatINR(monthly)} ·{" "}
            {t("onboard.suggestedLimit")}: {formatINR(suggested)}
          </small>
        ) : null}
        <label className="onboard-field">
          <span>{t("setup.add")}</span>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as AddMethod)}
          >
            <option value="import">{t("onboard.addImport")}</option>
            <option value="manual">{t("onboard.addManual")}</option>
            <option value="tour">{t("onboard.addTour")}</option>
          </select>
        </label>
        {!customLimit && suggested > 0 ? (
          <label className="check-lbl">
            <input
              type="checkbox"
              checked={applyBudget}
              onChange={(e) => setApplyBudget(e.target.checked)}
            />
            {t("onboard.useBudget")} ({formatINR(suggested)})
          </label>
        ) : null}
        {error ? (
          <div className="badge badge-err" role="alert">
            {error}
          </div>
        ) : null}
        {saved ? (
          <div className="badge badge-ok" role="status">
            {t("setup.saved")}
          </div>
        ) : null}
        <div className="inline-row">
          <button type="button" disabled={busy} onClick={() => void save()}>
            <Save size={15} /> {t("setup.save")}
          </button>
          <button type="button" className="btn-ghost" onClick={onTakeTour}>
            <Compass size={15} /> {t("setup.tour")}
          </button>
        </div>
      </div>

      {confirm&&<dialog ref={node=>{if(node&&!node.open)node.showModal()}} onCancel={()=>{password("");showConfirm(false)}} className="resetDialog">
        <h2>{t("setup.resetTitle")}</h2><p>{t("setup.resetBody")}</p>
        <label>{t("ui.password")}<input autoComplete="new-password" type="password" value={pass} onChange={e=>password(e.target.value)}/></label>
        <button type="button" className="btn-ghost" disabled={busy} onClick={async()=>{try{
          const json=await onExport(pass);const a=document.createElement("a");
          a.href=URL.createObjectURL(new Blob([json],{type:"application/json"}));a.download="undiyal-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);password("");setError("");
        }catch(e){setError(String(e))}}}>{t("ui.download")}</button>
        {error&&<p role="alert">{error}</p>}
        <p>{t("setup.resetConfirm")}</p><div className="inline-row">
        <button type="button" onClick={()=>{password("");showConfirm(false)}}>{t("common.cancel")}</button>
        <button type="button" disabled={busy} className="btn-danger" onClick={()=>{showConfirm(false);void onReset()}}>{t("setup.resetBtn")}</button></div>
      </dialog>}
      <div className="tools-card stack setup-danger">
        <b>
          <TriangleAlert size={15} aria-hidden="true" /> {t("setup.resetTitle")}
        </b>
        <small style={{ color: "var(--ink-muted)" }}>{t("setup.resetBody")}</small>
        <small style={{ color: "var(--ink-muted)" }}>{t("setup.resetHint")}</small>
        <div>
          <button
            type="button"
            className="btn-danger"
            disabled={busy}
            onClick={()=>{setError("");showConfirm(true)}}
          >
            <RotateCcw size={15} /> {t("setup.resetBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
