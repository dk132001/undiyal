"use client";

import { useMemo } from "react";
import { forecastMonthlyBills } from "../finance";
import { formatINR, type AiCategorizePreview, type InsightsData, type Row } from "./types";

export type InsightsCardProps = {
  rows?: Row[];
  filterAccount?: string;
  from?: string;
  to?: string;
  insightsData: InsightsData;
  insightBullets: string[];
  insightMode: "offline" | "sarvam";
  insightConsent: boolean;
  insightLang: "en" | "ta";
  busy: boolean;
  aiCatPreview: AiCategorizePreview | null;
  aiCatChecked: Record<string, boolean>;
  onInsightConsentChange: (consent: boolean) => void;
  onExplain: (lang: "en" | "ta") => void;
  onOpenAiCategorizePreview: () => void;
  onToggleAiCatChecked: (hintId: string, checked: boolean) => void;
  onSendAiCategorize: () => void;
  onCloseAiCatPreview: () => void;
};

export function InsightsCard({
  rows = [],
  filterAccount = "all",
  from = "",
  to = "",
  insightsData,
  insightBullets,
  insightMode,
  insightConsent,
  insightLang,
  busy,
  aiCatPreview,
  aiCatChecked,
  onInsightConsentChange,
  onExplain,
  onOpenAiCategorizePreview,
  onToggleAiCatChecked,
  onSendAiCategorize,
  onCloseAiCatPreview,
}: InsightsCardProps) {
  const forecast = useMemo(() => forecastMonthlyBills(rows, filterAccount, from, to),
    [rows, filterAccount, from, to]);
  const showSavedPreview =
    aiCatPreview !== null && aiCatPreview.target === "saved";
  const allCandidatesUnchecked =
    showSavedPreview &&
    aiCatPreview.candidates.every((c) => !aiCatChecked[c.hintId]);

  return (
    <article className="insights-card" aria-labelledby="insights-heading">
      <div className="insights-header">
        <div className="inline-row">
          <h2 id="insights-heading" className="insights-title">
            Spending Insights
          </h2>
          <span
            className={
              insightMode === "sarvam" ? "badge insights-ai-badge" : "badge"
            }
          >
            {insightMode === "sarvam" ? "AI-assisted" : "Offline"}
          </span>
        </div>
        {insightsData.uncategorizedCount > 0 ? (
          <div className="insights-actions">
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy}
              onClick={onOpenAiCategorizePreview}
            >
              Categorize {insightsData.uncategorizedCount} unresolved saved
              row(s)
            </button>
          </div>
        ) : null}
      </div>

      {showSavedPreview ? (
        <div
          className="card-sub stack"
          role="region"
          aria-label="AI categorization preview"
        >
          <b>AI categorization preview (saved unresolved rows)</b>
          <small>
            Review the non-personal merchant hints below. Only checked hints
            will be sent to Sarvam AI for category suggestions. Uncheck any to
            exclude.
            {aiCatPreview.skippedUnsafeCount > 0
              ? ` ${aiCatPreview.skippedUnsafeCount} generic/unsafe row(s) excluded locally.`
              : ""}
          </small>
          {aiCatPreview.candidates.length === 0 ? (
            <small>
              No eligible merchant hints to send (all unresolved rows were
              excluded locally).
            </small>
          ) : (
            aiCatPreview.candidates.map((c) => (
              <label className="check-lbl" key={c.hintId}>
                <input
                  type="checkbox"
                  checked={Boolean(aiCatChecked[c.hintId])}
                  onChange={(e) =>
                    onToggleAiCatChecked(c.hintId, e.target.checked)
                  }
                />
                <span>
                  {c.hint} ({c.tempIds.length} row
                  {c.tempIds.length === 1 ? "" : "s"})
                </span>
              </label>
            ))
          )}
          <div className="insights-actions">
            <button
              type="button"
              disabled={busy || allCandidatesUnchecked}
              onClick={onSendAiCategorize}
            >
              Send selected hints to Sarvam AI
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={onCloseAiCatPreview}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <div className="insights-summary inline-row">
        <small>
          Coverage:{" "}
          <b className="tabular-amount">
            {insightsData.coveragePercent.toFixed(1)}%
          </b>{" "}
          ({insightsData.uncategorizedCount} uncategorized of{" "}
          {insightsData.totalEligibleCount})
        </small>
        {insightsData.repeatedMerchants?.length ? (
          <small>
            Repeated:{" "}
            {insightsData.repeatedMerchants
              .slice(0, 3)
              .map(
                (m) => `${m.merchant} (${m.count}×, ${formatINR(m.paise)})`,
              )
              .join(", ")}
          </small>
        ) : null}
      </div>

      {insightsData.topCategories?.length ? (
        <div className="insights-highlights">
          {insightsData.topCategories.slice(0, 4).map((c) => (
            <div className="insights-highlight-item" key={c.category}>
              <div>
                <b>{c.category}</b>
              </div>
              <small className="tabular-amount">
                {formatINR(c.paise)} ({c.percent.toFixed(1)}%)
              </small>
            </div>
          ))}
        </div>
      ) : null}

      {forecast.length > 0 && (
        <details className="insights-narrative">
          <summary>Expected repeat payments · {forecast.length} · {formatINR(forecast.reduce((n,b) => n+b.paise,0))}</summary>
          <small>Based on three consecutive months of similar charges. Check the dates with your provider. These estimates do not change your balance.</small>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {forecast.map((bill,i) => (
              <li key={i}>
                <time dateTime={bill.expectedDate}>{new Date(bill.expectedDate+"T00:00:00Z").toLocaleDateString("en-IN", { day:"numeric", month:"short", year:"numeric", timeZone:"UTC" })}</time>
                {" · "}{bill.label} · <b className="tabular-amount">{formatINR(bill.paise)}</b>
                <small> · Last paid {bill.lastDate}</small>
              </li>
            ))}
          </ul>
        </details>
      )}

      {insightBullets.length > 0 ? (
        <div className="insights-narrative" aria-live="polite">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {insightBullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="insights-consent-bar">
        <label className="check-lbl">
          <input
            type="checkbox"
            checked={insightConsent}
            onChange={(e) => onInsightConsentChange(e.target.checked)}
          />
          <span>
            Share standard category percentages, coverage, unresolved count and
            period trend (no amounts, dates, or merchants) with Sarvam AI to
            generate this explanation.
          </span>
        </label>
        <div
          className="insights-lang-toggle"
          role="group"
          aria-label="Insights explanation language"
        >
          <button
            type="button"
            className="insights-lang-btn"
            disabled={busy}
            aria-pressed={insightLang === "en" && insightBullets.length > 0}
            onClick={() => onExplain("en")}
          >
            Explain in English
          </button>
          <button
            type="button"
            className="insights-lang-btn"
            disabled={busy}
            aria-pressed={insightLang === "ta" && insightBullets.length > 0}
            onClick={() => onExplain("ta")}
          >
            தமிழில் விளக்கு (Tamil)
          </button>
        </div>
      </div>
    </article>
  );
}
