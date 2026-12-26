"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Compass, Mic, Upload, X } from "lucide-react";
import type { TFn } from "../i18n";

const STEPS = [
  { title: "tour.1t", body: "tour.1b", example: "tour.1e", kind: "add" },
  { title: "tour.2t", body: "tour.2b", example: "tour.2e", kind: "review" },
  { title: "tour.3t", body: "tour.3b", example: "tour.3e", kind: "plan" },
  { title: "tour.4t", body: "tour.4b", example: "tour.4e", kind: "talk" },
] as const;

export function QuickTour({
  hasRows,switchSection,open,
  t,
  finishLabel,
  onClose,
}: {
  hasRows:boolean;switchSection:(v:"overview"|"insights"|"transactions")=>void;open: boolean;
  t: TFn;
  finishLabel: string;
  onClose: (start: boolean) => void;
}) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(()=>{
    if(!open)return;
    if(hasRows)switchSection(step===1?"transactions":step===3?"insights":"overview");
    let target:HTMLElement|null=null;
    const frame=requestAnimationFrame(()=>{
      target=document.querySelector<HTMLElement>(hasRows?[".bento-header","[data-tour=review] .bento-card-header",".daily-plan",".voiceHero"][step]:".empty-hero");
      if(target){target.classList.add("tourFocus");target.scrollIntoView({block:"start"})}
    });
    return ()=>{cancelAnimationFrame(frame);target?.classList.remove("tourFocus")};
  },[step,hasRows,open,switchSection]);
  if (!open) return null;
  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div
      className={"modal-backdrop tour-backdrop"+(hasRows?" tour-live":"")}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(false);
      }}
    >
      <div className="modal-sheet tour-card">
        <div className="tour-head">
          <div>
            <span className="badge">
              <Compass size={13} aria-hidden="true" /> {t("tour.title")}
            </span>
            <h2 id="tour-title" className="tour-title">
              {t(current.title)}
            </h2>
            <small className="onboard-hint">
              {t("tour.sub")} · {t("tour.step", { n: step + 1 })}
            </small>
          </div>
          <button
            type="button"
            className="btn-ghost btn-icon"
            aria-label={t("tour.skip")}
            onClick={() => onClose(false)}
          >
            <X size={16} />
          </button>
        </div>

        {!hasRows && <><small>{t("ui.example")}</small><div className={`tour-illustration tour-${current.kind}`} aria-hidden="true">
          {current.kind === "add" ? (
            <div className="tour-example-rows">
              <span className="tour-chip">
                <Upload size={14} /> CSV · Excel · PDF
              </span>
              <span className="tour-chip">
                <Mic size={14} /> “Chai ₹20”
              </span>
              <span className="tour-example-line">
                <b>Chai</b>
                <span>Dining</span>
                <strong>₹20.00</strong>
              </span>
            </div>
          ) : null}
          {current.kind === "review" ? (
            <div className="tour-example-rows">
              <span className="tour-example-line">
                <b>Swiggy</b>
                <span>Food</span>
                <strong>₹240.00</strong>
              </span>
              <span className="tour-example-line">
                <b>Metro</b>
                <span>Travel</span>
                <strong>₹65.50</strong>
              </span>
              <span className="tour-ok">
                <Check size={14} /> {t("tour.2e")}
              </span>
              <span className="tour-review-actions">
                <span className="tour-btn-ghost">{t("common.cancel")}</span>
                <span className="tour-btn">{t("common.save")}</span>
              </span>
            </div>
          ) : null}
          {current.kind === "plan" ? (
            <div className="tour-example-rows">
              <div className="tour-plan-grid">
                <span>
                  <small>{t("plan.todayLimit")}</small>
                  <b>₹1,000</b>
                </span>
                <span>
                  <small>{t("plan.spentToday")}</small>
                  <b>₹170</b>
                </span>
                <span>
                  <small>{t("plan.leftToday")}</small>
                  <b>₹830</b>
                </span>
              </div>
              <span className="tour-example-bars">
                <i style={{ width: "38%" }} />
                <i style={{ width: "62%" }} />
                <i style={{ width: "24%" }} />
                <i style={{ width: "80%" }} />
                <i style={{ width: "46%" }} />
                <i style={{ width: "17%" }} />
              </span>
            </div>
          ) : null}
          {current.kind === "talk" ? (
            <div className="tour-example-rows">
              <span className="tour-question">{t("tour.4e")}</span>
              <span className="tour-answer">
                {t("tour.4t")}
                <small>{t("setup.talk")}</small>
              </span>
              <span className="tour-chips">
                <span className="tour-chip">தமிழ்</span>
                <span className="tour-chip">हिन्दी</span>
                <span className="tour-chip">English</span>
                <span className="tour-chip">+8</span>
              </span>
            </div>
          ) : null}
        </div>

        </>}
        <p className="tour-body">{t(current.body)}</p>
        {current.kind !== "plan" ? (
          <p className="tour-example">{t(current.example)}</p>
        ) : null}

        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={i === step ? "is-on" : ""} />
          ))}
        </div>

        <div className="onboard-nav">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => (step === 0 ? onClose(false) : setStep((s) => s - 1))}
          >
            <ArrowLeft size={15} /> {step === 0 ? t("tour.skip") : t("common.back")}
          </button>
          {!last ? (
            <button type="button" onClick={() => setStep((s) => s + 1)}>
              {t("common.next")} <ArrowRight size={15} />
            </button>
          ) : (
            <button type="button" onClick={() => onClose(true)}>
              <Check size={15} /> {finishLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
