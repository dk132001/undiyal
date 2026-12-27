"use client";

import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Lightbulb,
  PiggyBank,
  Plus,
  Target,
  Wallet,
} from "lucide-react";
import { formatINR, type SummaryResult } from "./types";
import type { TFn } from "../i18n";

function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

function dayOfMonth(iso: string): number {
  const day = Number(iso.slice(8, 10));
  return Number.isFinite(day) && day > 0 ? day : 1;
}

type InsightTone = "warn" | "ok" | "info";

type Insight = {
  tone: InsightTone;
  icon: ReactNode;
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
};

function buildInsight({
  summary,
  categoryTotals,
  overallBudget,
  reviewPaymentCount,
  month,
  todayISO,
  onReview,
  onOpenBudgets,
  onViewInsights,
  onViewCategory,
  onAddExpense,
  t,
}: {
  summary: SummaryResult;
  categoryTotals: [string, number][];
  overallBudget: number;
  reviewPaymentCount: number;
  month: string;
  todayISO: string;
  onReview: () => void;
  onOpenBudgets: () => void;
  onViewInsights: () => void;
  onViewCategory: (category: string) => void;
  onAddExpense: () => void;
  t: TFn;
}): Insight {
  const currentMonth = todayISO.slice(0, 7);
  const netSpendPaise = summary.netSpendPaise;

  // a) Payments still needing a category / review.
  if (reviewPaymentCount > 0) {
    return {
      tone: "warn",
      icon: <AlertTriangle size={16} aria-hidden="true" />,
      title: t("home.reviewTitle", { n: reviewPaymentCount }),
      body: t("home.reviewBody"),
      actionLabel: t("home.reviewAction"),
      onAction: onReview,
    };
  }

  // b) Over the monthly limit.
  if (overallBudget > 0 && netSpendPaise > overallBudget) {
    return {
      tone: "warn",
      icon: <AlertTriangle size={16} aria-hidden="true" />,
      title: t("home.overBudgetTitle"),
      body: t("home.overBudgetBody", {
        amount: formatINR(netSpendPaise - overallBudget),
      }),
      actionLabel: t("home.adjustBudget"),
      onAction: onOpenBudgets,
    };
  }

  // c) Budget in progress for the current month: show what is left per day.
  if (overallBudget > 0 && netSpendPaise > 0 && month === currentMonth) {
    const remainingPaise = overallBudget - netSpendPaise;
    const remainingDays = Math.max(
      1,
      daysInMonth(month) - dayOfMonth(todayISO) + 1,
    );
    const perDayPaise = Math.max(
      0,
      Math.round(remainingPaise / remainingDays),
    );
    return {
      tone: "ok",
      icon: <PiggyBank size={16} aria-hidden="true" />,
      title: t("home.budgetLeftTitle", { amount: formatINR(remainingPaise) }),
      body: t("home.budgetLeftBody", { perDay: formatINR(perDayPaise) }),
      actionLabel: t("home.insightAction"),
      onAction: onViewInsights,
    };
  }

  // d) Largest spending category (deterministic tie-break by category name).
  const totalPaise = categoryTotals.reduce((sum, [, paise]) => sum + paise, 0);
  if (categoryTotals.length > 0 && totalPaise > 0) {
    const [category, paise] = [...categoryTotals].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    )[0];
    const percent = Math.round((paise / totalPaise) * 100);
    return {
      tone: "info",
      icon: <Target size={16} aria-hidden="true" />,
      title: t("home.topCategoryTitle", { category }),
      body: t("home.topCategoryBody", {
        category,
        amount: formatINR(paise),
        percent,
      }),
      actionLabel: t("home.topCategoryAction", { category }),
      onAction: () => onViewCategory(category),
    };
  }

  // e) No monthly limit configured yet.
  if (overallBudget <= 0) {
    return {
      tone: "info",
      icon: <Wallet size={16} aria-hidden="true" />,
      title: t("home.setLimitTitle"),
      body: t("home.setLimitBody"),
      actionLabel: t("home.setLimit"),
      onAction: onOpenBudgets,
    };
  }

  // f) Nothing to analyse yet.
  return {
    tone: "info",
    icon: <Plus size={16} aria-hidden="true" />,
    title: t("home.addTitle"),
    body: t("home.addBody"),
    actionLabel: t("empty.addCta"),
    onAction: onAddExpense,
  };
}

export function ActionableInsightCard({
  summary,
  categoryTotals,
  overallBudget,
  reviewPaymentCount,
  month,
  todayISO,
  onReview,
  onOpenBudgets,
  onViewInsights,
  onViewCategory,
  onAddExpense,
  t,
}: {
  summary: SummaryResult;
  categoryTotals: [string, number][];
  overallBudget: number;
  reviewPaymentCount: number;
  month: string;
  todayISO: string;
  onReview: () => void;
  onOpenBudgets: () => void;
  onViewInsights: () => void;
  onViewCategory: (category: string) => void;
  onAddExpense: () => void;
  t: TFn;
}) {
  const insight = buildInsight({
    summary,
    categoryTotals,
    overallBudget,
    reviewPaymentCount,
    month,
    todayISO,
    onReview,
    onOpenBudgets,
    onViewInsights,
    onViewCategory,
    onAddExpense,
    t,
  });

  return (
    <section
      className="bento-card actionable-insight"
      aria-labelledby="actionable-insight-title"
      data-tone={insight.tone}
      style={{ minWidth: 0, overflowWrap: "anywhere" }}
    >
      <span className="badge actionable-insight-badge">
        <Lightbulb size={13} aria-hidden="true" />
        {t("home.insight")}
      </span>
      <h3 id="actionable-insight-title" className="actionable-insight-title">
        <span className="actionable-insight-icon" aria-hidden="true">
          {insight.icon}
        </span>
        {insight.title}
      </h3>
      <p className="actionable-insight-body">{insight.body}</p>
      <button
        type="button"
        className="actionable-insight-action"
        onClick={insight.onAction}
      >
        {insight.actionLabel}
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </section>
  );
}
