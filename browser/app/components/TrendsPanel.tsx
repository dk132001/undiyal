"use client";

import { Share2 } from "lucide-react";
import { formatINR, type SummaryResult } from "./types";

export type TrendsPanelProps = {
  periodLabel: string;
  summary: SummaryResult;
  overallBudget: number;
  singleMonth: boolean;
  budgets: Record<string, number>;
  monthlyTotals: [string, number][];
  categoryTotals: [string, number][];
  shareText: string;
  onGenerateShare: () => void;
  onCopyShare: () => void;
  onCloseShare: () => void;
};

export function TrendsPanel({
  periodLabel,
  summary,
  overallBudget,
  singleMonth,
  budgets,
  monthlyTotals,
  categoryTotals,
  shareText,
  onGenerateShare,
  onCopyShare,
  onCloseShare,
}: TrendsPanelProps) {
  const maxMonthly = monthlyTotals.reduce((m, [, p]) => (p > m ? p : m), 0);
  const maxCategory = categoryTotals.reduce((m, [, p]) => (p > m ? p : m), 0);

  return (
    <article className="trends-panel" aria-labelledby="trends-heading">
      <div className="trends-header">
        <h2 id="trends-heading" className="insights-title">
          Trends ({periodLabel})
        </h2>
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={onGenerateShare}
        >
          <Share2 size={14} aria-hidden="true" /> Totals-only share
        </button>
      </div>

      {shareText ? (
        <div
          className="trends-share-box stack"
          role="region"
          aria-label="Totals-only share preview"
        >
          <small>
            Totals-only preview (no account IDs, UTRs, or raw rows):
          </small>
          <textarea
            readOnly
            aria-label="Totals-only summary text"
            value={shareText}
            className="trends-share-preview"
          />
          <div className="trends-share-actions">
            <button type="button" onClick={onCopyShare}>
              Copy summary
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={onCloseShare}
            >
              Close
            </button>
          </div>
        </div>
      ) : null}

      <div className="insights-summary inline-row">
        <small>
          Confirmed spending (Net Spend):{" "}
          <b className="tabular-amount">{formatINR(summary.netSpendPaise)}</b>
        </small>
        <small>
          Money out (all debits):{" "}
          <b className="tabular-amount">
            {formatINR(
              summary.cashOutflowPaise ?? summary.grossDebitsPaise,
            )}
          </b>
        </small>
        <small>
          Matched refunds:{" "}
          <b className="tabular-amount">{formatINR(summary.refundsPaise)}</b>
        </small>
        {overallBudget > 0 ? (
          <small>
            Budget:{" "}
            <b className="tabular-amount">{formatINR(overallBudget)}</b>
          </small>
        ) : null}
      </div>

      <div className="trends-grid">
        <div className="trends-card stack">
          <b>Monthly confirmed spending</b>
          {monthlyTotals.length === 0 ? (
            <p className="tools-empty">No spending in filtered range.</p>
          ) : (
            <div className="trends-month-list">
              {monthlyTotals.map(([ym, p]) => {
                const widthPct =
                  maxMonthly > 0 ? Math.max(4, (p / maxMonthly) * 100) : 0;
                return (
                  <div className="trends-month-row" key={ym}>
                    <div className="inline-row" style={{ justifyContent: "space-between" }}>
                      <span className="tabular-amount">{ym}</span>
                      <b className="tabular-amount">{formatINR(p)}</b>
                    </div>
                    <div className="trends-bar-track" aria-hidden="true">
                      <div
                        className="trends-bar-fill"
                        style={{ width: `${widthPct.toFixed(1)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="trends-card stack">
          <b>Confirmed spending by category</b>
          {categoryTotals.length === 0 ? (
            <p className="tools-empty">No category data in filtered range.</p>
          ) : (
            <div className="trends-category-list">
              {categoryTotals.map(([cat, p]) => {
                const catBudget = singleMonth ? budgets[cat] || 0 : 0;
                const isOver = catBudget > 0 && p > catBudget;
                const widthPct =
                  maxCategory > 0 ? Math.max(4, (p / maxCategory) * 100) : 0;
                return (
                  <div className="trends-category-row" key={cat}>
                    <div className="inline-row" style={{ justifyContent: "space-between" }}>
                      <div>
                        <b>{cat}</b>{" "}
                        {catBudget > 0 ? (
                          <small
                            className={`tabular-amount ${isOver ? "budget-over" : "budget-ok"}`}
                          >
                            {isOver
                              ? `${formatINR(p - catBudget)} over ${formatINR(catBudget)}`
                              : `${formatINR(catBudget - p)} left of ${formatINR(catBudget)}`}
                          </small>
                        ) : null}
                      </div>
                      <b className="tabular-amount">{formatINR(p)}</b>
                    </div>
                    <div className="trends-bar-track" aria-hidden="true">
                      <div
                        className={`trends-bar-fill ${isOver ? "trends-bar-fill--over" : ""}`}
                        style={{ width: `${widthPct.toFixed(1)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
