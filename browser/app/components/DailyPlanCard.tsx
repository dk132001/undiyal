"use client";

import { CalendarClock, Wallet } from "lucide-react";
import { formatINR, type Row } from "./types";
import { summarizeLedger } from "../finance";
import type { TFn } from "../i18n";
import {
  dailyIncomePaise,
  daysInMonth,
  monthlyIncomePaise,
  planForToday,
  type Setup,
} from "../setup";

export function DailyPlanCard({
  setup,
  rows,
  overallBudget,
  selectedMonth,
  todayISO,
  t,
}: {
  setup: Setup;
  rows: Row[];
  overallBudget: number;
  selectedMonth: string;
  todayISO: string;
  t: TFn;
}) {
  if (!setup.onboarded) return null;
  const limit = overallBudget > 0 ? overallBudget : 0;
  selectedMonth=todayISO.slice(0,7);
  const monthEnd = `${selectedMonth}-${String(daysInMonth(selectedMonth)).padStart(2, "0")}`;
  // Net consumption only: transfers, investments, cash withdrawals and card
  // bill payments are excluded, and matched refunds reduce the total.
  const monthlyNet = summarizeLedger(
    rows,
    [],
    "all",
    `${selectedMonth}-01`,
    monthEnd,
  );
  const plan = planForToday(
    [{ date: todayISO, paise: monthlyNet.daily[todayISO] || 0 }],
    limit,
    selectedMonth,
    todayISO,
  );
  const monthly = monthlyIncomePaise(setup);
  const over = limit>0 && plan.leftTodayPaise < 0;

  return (
    <section className="bento-card daily-plan" aria-label={t("plan.title")}>
      <div className="daily-plan-head">
        <div>
          <h3 className="bento-card-title">
            <CalendarClock size={16} aria-hidden="true" /> {t("plan.title")}
          </h3>
          <small className="onboard-hint">{t("plan.basis")}</small>
        </div>
        <span className="badge">
          <Wallet size={13} aria-hidden="true" />
          {formatINR(monthly)} / {t("onboard.monthly")}
        </span>
      </div>
      <div className="daily-plan-grid">
        <div>
          <small>{t("plan.dailyIncome")}</small>
          <strong className="tabular-amount">
            {formatINR(dailyIncomePaise(setup, selectedMonth))}
          </strong>
        </div>
        <div>
          <small>{t("plan.monthlyLimit")}</small>
          <strong className="tabular-amount">
            {limit > 0 ? formatINR(limit) : "—"}
          </strong>
        </div>
        <div>
          <small>{t("plan.todayLimit")}</small>
          <strong className="tabular-amount">{limit?formatINR(plan.dailyLimitPaise):"-"}</strong>
        </div>
        <div>
          <small>{t("plan.spentToday")}</small>
          <strong className="tabular-amount">{formatINR(plan.spentTodayPaise)}</strong>
        </div>
        <div className={over ? "is-over" : "is-left"}>
          <small>{over ? t("plan.overToday") : t("plan.leftToday")}</small>
          <strong className="tabular-amount">
            {limit?formatINR(Math.abs(plan.leftTodayPaise)):"-"}
          </strong>
        </div>
      </div>
      {limit <= 0 ? <p className="onboard-hint">{t("plan.noBudget")}</p> : null}
    </section>
  );
}
