"use client";

import {
  AlertTriangle,
  Lightbulb,
  ListChecks,
  Wallet,
} from "lucide-react";
import { formatINR, type SummaryResult } from "./types";
import type { TFn } from "../i18n";

export function HomeSummaryCard({
  summary,
  overallBudget,
  monthLabel,
  todayISO,
  selectedMonth,
  dailyLimitPaise,
  spentTodayPaise,
  onViewTransactions,
  onViewInsights,
  onReview,
  onOpenBudgets,
  t,
}: {
  summary: SummaryResult;
  overallBudget: number;
  monthLabel: string;
  todayISO: string;
  selectedMonth: string;
  dailyLimitPaise: number;
  spentTodayPaise: number;
  onViewTransactions: () => void;
  onViewInsights: () => void;
  onReview: () => void;
  onOpenBudgets: () => void;
  t: TFn;
}) {
  const netSpendPaise = summary.netSpendPaise;
  const moneyOutPaise = summary.cashOutflowPaise ?? summary.grossDebitsPaise;
  const moneyInPaise = summary.totalCreditsPaise;
  const excludedPaise = summary.excludedDebitsPaise;
  const hasBudget = overallBudget > 0;
  const remainingPaise = overallBudget - netSpendPaise;
  const isOverBudget = hasBudget && remainingPaise < 0;

  const needsReview =
    (summary.uncertainRefundIds?.length || 0) +
    (summary.unmatchedSettlementIds?.length || 0) +
    (summary.unmatchedTransferIds?.length || 0);

  const isCurrentMonth = selectedMonth === todayISO.slice(0, 7);
  const showToday = isCurrentMonth && dailyLimitPaise > 0;
  const todayLeftPaise = dailyLimitPaise - spentTodayPaise;
  const isOverToday = todayLeftPaise < 0;

  return (
    <section
      className="bento-card home-summary"
      aria-labelledby="home-summary-title"
      style={{ minWidth: 0, overflowWrap: "anywhere" }}
    >
      <header className="home-summary-head">
        <span className="badge">{monthLabel}</span>
        <h2 id="home-summary-title" className="home-summary-title">
          {t("home.title")}
        </h2>
      </header>

      <div className="home-summary-primary">
        <div className="bento-card-title">{t("home.confirmed")}</div>
        <strong className="hero-figure tabular-amount">
          {formatINR(netSpendPaise)}
        </strong>
        <p className="hero-sub">{t("home.confirmedNote")}</p>
      </div>

      <div className="home-summary-budget">
        {hasBudget ? (
          <p
            className={`home-summary-budget-line${
              isOverBudget ? " home-summary-over" : ""
            }`}
          >
            <span>
              {isOverBudget ? t("home.overBudget") : t("home.leftBudget")}
            </span>{" "}
            <strong className="tabular-amount">
              {formatINR(Math.abs(remainingPaise))}
            </strong>
          </p>
        ) : (
          <div className="inline-row home-summary-budget-empty">
            <p className="hero-sub">{t("home.noBudget")}</p>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={onOpenBudgets}
            >
              <Wallet size={13} aria-hidden="true" /> {t("home.setLimit")}
            </button>
          </div>
        )}
      </div>

      {showToday ? (
        <dl className="home-summary-today">
          <div>
            <dt>{t("home.todayLimit")}</dt>
            <dd className="tabular-amount">{formatINR(dailyLimitPaise)}</dd>
          </div>
          <div>
            <dt>{t("home.spentToday")}</dt>
            <dd className="tabular-amount">{formatINR(spentTodayPaise)}</dd>
          </div>
          <div className={isOverToday ? "home-summary-over" : undefined}>
            <dt>{isOverToday ? t("home.overToday") : t("home.leftToday")}</dt>
            <dd className="tabular-amount">
              {formatINR(Math.abs(todayLeftPaise))}
            </dd>
          </div>
        </dl>
      ) : null}

      <dl className="home-summary-secondary">
        <div>
          <dt>{t("home.moneyOut")}</dt>
          <dd className="tabular-amount">{formatINR(moneyOutPaise)}</dd>
        </div>
        <div>
          <dt>{t("home.moneyIn")}</dt>
          <dd className="tabular-amount">{formatINR(moneyInPaise)}</dd>
        </div>
      </dl>

      {excludedPaise > 0 ? (
        <p className="hero-sub home-summary-note">
          {t("home.excludedNote", { amount: formatINR(excludedPaise) })}
        </p>
      ) : null}

      {needsReview > 0 ? (
        <div className="home-summary-review">
          <p className="hero-sub home-summary-review-line">
            <AlertTriangle size={14} aria-hidden="true" />{" "}
            {t("home.reviewTitle", { n: needsReview })}
          </p>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={onReview}
          >
            {t("home.reviewPayments", { n: needsReview })}
          </button>
        </div>
      ) : null}

      <div className="inline-row home-summary-actions">
        <button
          type="button"
          className="home-summary-cta"
          onClick={onViewTransactions}
        >
          <ListChecks size={15} aria-hidden="true" />
          {t("home.viewTransactions")}
        </button>
        <button type="button" className="btn-ghost" onClick={onViewInsights}>
          <Lightbulb size={15} aria-hidden="true" />
          {t("home.viewInsights")}
        </button>
      </div>

      <details className="home-summary-details">
        <summary>{t("home.howItAdds")}</summary>
        <dl className="home-summary-breakdown">
          <div>
            <dt>{t("home.grossDebits")}</dt>
            <dd className="tabular-amount">
              {formatINR(summary.grossDebitsPaise)}
            </dd>
          </div>
          <div>
            <dt>{t("home.matchedRefunds")}</dt>
            <dd className="tabular-amount">
              {formatINR(summary.refundsPaise)}
            </dd>
          </div>
          <div>
            <dt>{t("home.excluded")}</dt>
            <dd className="tabular-amount">
              {formatINR(summary.excludedDebitsPaise)}
            </dd>
          </div>
          <div>
            <dt>{t("home.moneyOut")}</dt>
            <dd className="tabular-amount">{formatINR(moneyOutPaise)}</dd>
          </div>
          <div>
            <dt>{t("home.moneyIn")}</dt>
            <dd className="tabular-amount">{formatINR(moneyInPaise)}</dd>
          </div>
        </dl>
      </details>
    </section>
  );
}
