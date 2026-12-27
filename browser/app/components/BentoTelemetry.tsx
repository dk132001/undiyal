"use client";

import { useState, useMemo } from "react";
import { Check, Plus, Flame, TrendingUp, CalendarClock } from "lucide-react";
import { formatINR, type Row, type SummaryResult } from "./types";
import { isConsumptionRow } from "../finance";
import type { TFn } from "../i18n";

export type UpcomingBill = {
  id: string;
  title: string;
  category: string;
  paise: number;
  dueDate: string;
  paid?: boolean;
};

function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

export function HeroBentoRow({
  rows,
  summary,
  overallBudget,
  selectedMonth,
  todayISO,
}: {
  rows: Row[];
  summary: SummaryResult;
  overallBudget: number;
  selectedMonth: string;
  todayISO: string;
}) {
  const confirmedSpending = summary.netSpendPaise;
  const moneyOut = summary.cashOutflowPaise ?? summary.grossDebitsPaise;
  const moneyIn = summary.totalCreditsPaise;
  const needsReview =
    (summary.uncertainRefundIds?.length || 0) +
    (summary.unmatchedSettlementIds?.length || 0) +
    (summary.unmatchedTransferIds?.length || 0);
  const cards = [
    {label:"Confirmed spending", amount:confirmedSpending, note:"purchases minus matched refunds", color:"var(--text-primary)"},
    {label:"Money out", amount:moneyOut, note:"all withdrawals", color:"var(--text-primary)"},
    {label:"Money in", amount:moneyIn, note:"deposits/credits", color:"var(--accent-emerald)"},
  ];
  return <div className="bento-grid-12">
    {cards.map(c=><div key={c.label} className="bento-card col-4" style={{minWidth:0,display:"grid",gap:10,alignContent:"center"}}>
      <div className="bento-card-title">{c.label}</div>
      <strong style={{fontSize:"clamp(21px,2.15vw,34px)",fontVariantNumeric:"tabular-nums",letterSpacing:"-0.03em",color:c.color,overflowWrap:"anywhere"}}>{formatINR(c.amount)}</strong>
      <div className="hero-sub">{c.note}</div>
    </div>)}
    {overallBudget>0 && <div style={{gridColumn:"1 / -1"}}>Budget remaining · {formatINR(overallBudget-summary.netSpendPaise)}</div>}
    {summary.excludedDebitsPaise > 0 ? (
      <p className="hero-sub" style={{ gridColumn: "1 / -1", margin: 0 }}>
        Money out includes {formatINR(summary.excludedDebitsPaise)} in transfers, cash withdrawals, investments and card bill payments — not spending.
      </p>
    ) : null}
    {needsReview > 0 ? (
      <p className="hero-sub" style={{ gridColumn: "1 / -1", margin: 0 }}>
        {needsReview} payment(s) need review before confirmed spending changes.
      </p>
    ) : null}
  </div>;
}

export function DailyBurnChart({
  rows,
  selectedMonth,
  dailyLimitPaise,
  dailyNet,
}: {
  rows: Row[];
  selectedMonth: string;
  dailyLimitPaise: number;
  dailyNet?: Record<string, number>;
}) {
  const [chartMode, setChartMode] = useState<"bar" | "area">("bar");
  const [hoverDay, setHoverDay] = useState<{
    day: number;
    paise: number;
  } | null>(null);

  const totalDays = daysInMonth(selectedMonth);
  const days = useMemo(() => {
    const map = new Map<number, number>();
    if (dailyNet) {
      for (let d = 1; d <= totalDays; d++) {
        const key = `${selectedMonth}-${String(d).padStart(2, "0")}`;
        const value = dailyNet[key];
        if (typeof value === "number" && Number.isFinite(value)) {
          map.set(d, value);
        }
      }
    } else {
      for (const r of rows) {
        if (!isConsumptionRow(r) || !r.date.startsWith(selectedMonth)) continue;
        const d = Number(r.date.slice(8, 10));
        if (d >= 1 && d <= totalDays) {
          map.set(d, (map.get(d) || 0) + r.paise);
        }
      }
    }
    return Array.from({ length: totalDays }, (_, i) => ({
      day: i + 1,
      // Net consumption can dip below zero on refund-heavy days; show no bar.
      paise: Math.max(0, map.get(i + 1) || 0),
    }));
  }, [rows, selectedMonth, totalDays, dailyNet]);

  const maxVal = Math.max(
    dailyLimitPaise * 1.2,
    ...days.map((d) => d.paise),
    100,
  );
  const W = 620;
  const H = 180;
  const padB = 22;
  const plotH = H - padB;
  const limitY = plotH - (dailyLimitPaise / maxVal) * (plotH - 12);

  const areaPoints = days
    .map((d, i) => {
      const x = (i / Math.max(1, days.length - 1)) * (W - 20) + 10;
      const y = plotH - (d.paise / maxVal) * (plotH - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="bento-card col-8">
      <div className="bento-card-header">
        <div>
          <h3 className="bento-card-title">Daily Spending</h3>
          <small style={{ color: "var(--ink-muted)" }}>
            {dailyLimitPaise ? "Daily budget · "+formatINR(dailyLimitPaise) : "Confirmed spending by day"}
          </small>
        </div>
        <div className="inline-row">
          <button
            type="button"
            className="btn-pill"
            aria-pressed={chartMode === "bar"}
            onClick={() => setChartMode("bar")}
          >
            Bars
          </button>
          <button
            type="button"
            className="btn-pill"
            aria-pressed={chartMode === "area"}
            onClick={() => setChartMode("area")}
          >
            Area
          </button>
        </div>
      </div>

      <div className="svg-wrap" onMouseLeave={() => setHoverDay(null)}>
        {hoverDay ? (
          <div className="chart-tooltip">
            {selectedMonth}-{String(hoverDay.day).padStart(2, "0")}:{" "}
            {formatINR(hoverDay.paise)}
          </div>
        ) : null}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height="190"
          role="img"
          aria-label="Daily spending burn chart"
        >
          {/* Baseline */}
          <line
            x1="8"
            y1={plotH}
            x2={W - 8}
            y2={plotH}
            stroke="var(--border-subtle)"
            strokeWidth="1"
          />
          {/* Dashed Daily Limit Threshold */}
          <line
            x1="8"
            y1={limitY}
            x2={W - 8}
            y2={limitY}
            stroke={dailyLimitPaise?"var(--accent-amber)":"none"}
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />
          {chartMode === "bar" ? (
            days.map((d, i) => {
              const barW = Math.max(6, (W - 24) / days.length - 4);
              const x = 12 + i * ((W - 24) / days.length);
              const h = (d.paise / maxVal) * (plotH - 12);
              const y = plotH - h;
              const over = dailyLimitPaise>0 && d.paise > dailyLimitPaise;
              return (
                <rect
                  key={d.day}
                  x={x}
                  y={d.paise > 0 ? Math.min(y, plotH - 3) : plotH - 2}
                  width={barW}
                  height={d.paise > 0 ? Math.max(3, h) : 2}
                  rx="3"
                  fill={
                    d.paise === 0
                      ? "var(--bg-surface-sub)"
                      : over
                        ? "var(--accent-coral)"
                        : "var(--accent-emerald)"
                  }
                  onMouseEnter={() => setHoverDay(d)}
                  onClick={() => setHoverDay(d)}
                />
              );
            })
          ) : (
            <>
              <polygon
                fill="var(--accent-emerald-soft)"
                points={`10,${plotH} ${areaPoints} ${W - 10},${plotH}`}
              />
              <polyline
                fill="none"
                stroke="var(--accent-emerald)"
                strokeWidth="2.2"
                strokeLinejoin="round"
                points={areaPoints}
              />
              {days.map((d, i) => {
                const x = (i / Math.max(1, days.length - 1)) * (W - 20) + 10;
                const y = plotH - (d.paise / maxVal) * (plotH - 12);
                return (
                  <circle
                    key={d.day}
                    cx={x}
                    cy={y}
                    r="6"
                    fill="transparent"
                    onMouseEnter={() => setHoverDay(d)}
                    onClick={() => setHoverDay(d)}
                  />
                );
              })}
            </>
          )}
          {/* Day axis ticks */}
          {[1, 8, 15, 22, totalDays].map((tick) => {
            const x =
              ((tick - 1) / Math.max(1, totalDays - 1)) * (W - 20) + 10;
            return (
              <text
                key={tick}
                x={x}
                y={H - 4}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ink-muted)"
                fontFamily="var(--font-stack-mono)"
              >
                {tick}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function CategoryCapsCard({
  categoryTotals,
  budgets,
}: {
  categoryTotals: [string, number][];
  budgets: Record<string, number>;
}) {
  const top5 = categoryTotals.slice(0, 5);
  const total=categoryTotals.reduce((n,[,v])=>n+v,0);

  return (
    <div className="bento-card col-4">
      <div className="bento-card-header">
        <h3 className="bento-card-title">Top categories</h3>
        <span className="badge">Top 5</span>
      </div>
      {top5.length === 0 ? (
        <p className="hero-sub">No spending in this period yet.</p>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {top5.map(([cat, paise]) => {
            const cap = budgets[cat] || 0;
            const pct = Math.min(100, Math.round((paise / Math.max(1, cap||total)) * 100));
            const statusClass = !cap ? "" :
              pct >= 100
                ? "cap-fill--over"
                : pct >= 80
                  ? "cap-fill--warn"
                  : "";
            return (
              <div key={cat}>
                <div
                  className="inline-row"
                  style={{ justifyContent: "space-between", marginBottom: 4 }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{cat}</span>
                  <span className="tabular-amount" style={{ fontSize: 12 }}>
                    {formatINR(paise)}{cap ? " / "+formatINR(cap) : ""}
                  </span>
                </div>
                <div className="cap-track">
                  <div
                    className={`cap-fill ${statusClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function UpcomingBillsCard({
  bills,
  onMarkPaid,
  onAddBill,
  className,
  t,
}: {
  bills: UpcomingBill[];
  onMarkPaid: (bill: UpcomingBill) => void;
  onAddBill: (title: string, paise: number, dueDate: string) => void;
  className?: string;
  t: TFn;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [amt, setAmt] = useState("");
  const [due, setDue] = useState("2026-12-28");

  const unpaidTotal = bills
    .filter((b) => !b.paid)
    .reduce((n, b) => n + b.paise, 0);

  return (
    <div className={`bento-card ${className ?? "col-4"}`}>
      <div className="bento-card-header">
        <div>
          <h3 className="bento-card-title">{t("upcoming.title")}</h3>
          <small className="tabular-amount" style={{ color: "var(--ink-muted)" }}>
            {t("upcoming.unpaid", { amount: formatINR(unpaidTotal) })}
          </small>
        </div>
        <button
          type="button"
          className="btn-ghost btn-sm"
          aria-label={adding ? t("upcoming.closeForm") : t("upcoming.addAria")}
          aria-expanded={adding}
          onClick={() => setAdding((v) => !v)}
        >
          <Plus size={14} aria-hidden="true" /> {t("upcoming.add")}
        </button>
      </div>

      {adding ? (
        <div className="card-sub stack" style={{ marginBottom: 10 }}>
          <input
            placeholder={t("upcoming.titlePlaceholder")}
            aria-label={t("upcoming.titleLabel")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="inline-row">
            <input
              type="number"
              inputMode="decimal"
              placeholder={t("upcoming.amountPlaceholder")}
              aria-label={t("upcoming.amountLabel")}
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
            />
            <input
              type="date"
              aria-label={t("upcoming.dueLabel")}
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </div>
          <button
            type="button"
            aria-label={t("upcoming.addSubmit")}
            disabled={!title.trim() || Number(amt) <= 0}
            onClick={() => {
              onAddBill(title.trim(), Math.round(Number(amt) * 100), due);
              setTitle("");
              setAmt("");
              setAdding(false);
            }}
          >
            {t("upcoming.addSubmit")}
          </button>
        </div>
      ) : null}

      {bills.length === 0 ? (
        <p className="hero-sub">{t("upcoming.empty")}</p>
      ) : (
        <div className="stack" style={{ gap: 2 }}>
          {bills.map((b) => (
            <div className="tools-list-row" key={b.id}>
              <div>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 13,
                    textDecoration: b.paid ? "line-through" : "none",
                    opacity: b.paid ? 0.6 : 1,
                  }}
                >
                  {b.title}
                </div>
                <small style={{ color: "var(--ink-muted)" }}>
                  <CalendarClock size={11} /> {b.dueDate} · {b.category}
                </small>
              </div>
              <div className="inline-row">
                <b className="tabular-amount" style={{ fontSize: 13 }}>
                  {formatINR(b.paise)}
                </b>
                <button
                  type="button"
                  className={b.paid ? "btn-ghost btn-sm" : "btn-sm"}
                  disabled={Boolean(b.paid)}
                  onClick={() => onMarkPaid(b)}
                >
                  <Check size={13} /> {b.paid ? t("upcoming.paid") : t("upcoming.markPaid")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
