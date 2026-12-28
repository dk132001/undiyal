"use client";

import {Tumbler} from "../Pot";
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

      <div className="accounts-spread">
        <div className="home-summary-primary">
          <Tumbler/>
          <div className="amount-label">{showToday ? t(isOverToday?"home.overToday":"home.leftToday") : t("home.confirmed")}</div>
          <strong className={showToday?"lead-value":"hero-figure tabular-amount"}>{formatINR(showToday?Math.abs(todayLeftPaise):netSpendPaise)}</strong>
          {showToday ? <>
            <p>{t("home.spentToday")} <b>{formatINR(spentTodayPaise)}</b> / {formatINR(dailyLimitPaise)}</p>
            <div className="usage"><progress aria-label={t("home.todayLimit")} max={dailyLimitPaise} value={spentTodayPaise}/><b>{Math.round(100*spentTodayPaise/dailyLimitPaise)}%</b></div>
          </>:<p>{t("home.confirmedNote")}</p>}
        </div>
        <div className="home-summary-budget" data-wide={Math.max(Math.abs(netSpendPaise),Math.abs(remainingPaise))>=10000000}>
          {hasBudget ? <>
            <div className="amount-label">{t(isOverBudget?"home.overBudget":"home.leftBudget")}</div>
            <strong className={isOverBudget?"lead-value home-summary-over":"lead-value"}>{formatINR(Math.abs(remainingPaise))}</strong>
            <p className="spent-pair"><span>{t("home.confirmed")}</span> <b className={showToday?"hero-figure tabular-amount":undefined}>{formatINR(netSpendPaise)}</b> <span><span className="budget-slash">/ </span><span className="budget-caption">{t("ui.budgets")} · </span>{formatINR(overallBudget)}</span></p>
            <div className="usage"><progress aria-label={monthLabel} value={Math.max(0,netSpendPaise)} max={overallBudget}/><b>{Math.round(100*netSpendPaise/overallBudget)}%</b></div>
          </> : <>
            <div className="amount-label">{t("ui.budgets")}</div>
            <p>{t("home.noBudget")}</p>
            <button type="button" className="btn-ghost" onClick={onOpenBudgets}><Wallet size={15}/>{t("home.setLimit")}</button>
          </>}
        </div>
      </div>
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
