// Central money-meaning classification and ledger totals.
// Kept dependency-free (type-only imports) so it can be run directly with
// `node --experimental-strip-types --test app/finance.test.ts`.
import type { AccountInfo, ExpenseRow } from "./input";
import type { SummaryResult } from "./components/types";

export type MoneyMeaning =
  | "spending"
  | "refund"
  | "income"
  | "transfer"
  | "cash_withdrawal"
  | "investment"
  | "card_settlement"
  | "other_movement";

export type LedgerTotals = {
  summary: SummaryResult;
  /** Local drill-down only. Excluded from object spreads and JSON serialization. */
  netPurchases?: { row: ExpenseRow; paise: number }[];
  // Net consumption by original purchase category, sorted desc paise then category asc, >0 only.
  categories: [string, number][];
  // YYYY-MM net consumption by original purchase month, sorted ym desc, >0 only.
  monthly: [string, number][];
  // YYYY-MM-DD net consumption by original purchase date, only nonzero entries.
  daily: Record<string, number>;
};

export const MONEY_MEANINGS: { value: MoneyMeaning; label: string }[] = [
  { value: "spending", label: "Spending" },
  { value: "refund", label: "Refund" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
  { value: "cash_withdrawal", label: "Cash withdrawal" },
  { value: "investment", label: "Investment" },
  { value: "card_settlement", label: "Card settlement" },
  { value: "other_movement", label: "Other movement" },
];

const MEANING_VALUES = new Set<string>(MONEY_MEANINGS.map((m) => m.value));

const CREDIT_TRANSFER = new Set([
  "transfer",
  "self transfer",
  "own account transfer",
]);
const DEBIT_TRANSFER = new Set([
  "self transfer",
  "transfer",
  "own account transfer",
  "internal transfer",
]);

const CREDIT_CARD_SETTLEMENT = new Set([
  "credit bill",
  "card bill",
  "card settlement",
  "credit card payment",
]);
const DEBIT_CARD_SETTLEMENT = new Set([
  "credit bill",
  "credit card bill",
  "credit card payment",
  "card bill",
  "card settlement",
  "credit card settlement",
]);

const CREDIT_INVESTMENT = new Set(["investments", "investment", "sip"]);
const DEBIT_INVESTMENT = new Set([
  "investments",
  "investment",
  "sip",
  "mutual fund",
  "stocks",
  "equity",
  "ppf",
  "nps",
  "fixed deposit",
  "recurring deposit",
]);

const CASH_CATEGORIES = new Set([
  "cash",
  "cash withdrawal",
  "atm",
  "atm withdrawal",
]);

function nonEmpty(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function normCategory(category: string): string {
  return (category || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeMeaning(value?: string | null): MoneyMeaning | "" {
  if (typeof value !== "string") return "";
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return MEANING_VALUES.has(key) ? (key as MoneyMeaning) : "";
}

export function autoMeaning(
  category: string,
  direction?: string,
  matchedRefundTo?: string,
): MoneyMeaning {
  const cat = normCategory(category);
  const isCredit = direction === "credit";
  if (isCredit) {
    if (cat === "refund" || nonEmpty(matchedRefundTo)) return "refund";
    if (CREDIT_TRANSFER.has(cat)) return "transfer";
    if (CREDIT_CARD_SETTLEMENT.has(cat)) return "card_settlement";
    if (CREDIT_INVESTMENT.has(cat)) return "investment";
    if (CASH_CATEGORIES.has(cat)) return "cash_withdrawal";
    if (cat === "currency exchange") return "other_movement";
    return "income";
  }
  if (DEBIT_CARD_SETTLEMENT.has(cat)) return "card_settlement";
  if (DEBIT_TRANSFER.has(cat)) return "transfer";
  if (DEBIT_INVESTMENT.has(cat)) return "investment";
  if (CASH_CATEGORIES.has(cat)) return "cash_withdrawal";
  if (cat === "currency exchange") return "other_movement";
  return "spending";
}

export function meaningOf(row: {
  category: string;
  direction?: string;
  meaning?: string;
  matchedRefundTo?: string;
}): MoneyMeaning {
  const explicit = normalizeMeaning(row.meaning);
  if (explicit) return explicit;
  return autoMeaning(row.category, row.direction, row.matchedRefundTo);
}

export function meaningLabel(value?: string | null): string {
  const meaning = normalizeMeaning(value);
  if (!meaning) return "Unknown";
  const found = MONEY_MEANINGS.find((m) => m.value === meaning);
  return found ? found.label : "Unknown";
}

export function isConsumptionRow(row: ExpenseRow): boolean {
  if (row.direction === "credit") return false;
  return meaningOf(row) === "spending";
}

function normMerchant(s: string): string {
  return (s || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

// Mirrors the Go backend's refundMerchantMatches (backend/tally.go).
function refundMerchantMatches(debitItem: string, creditItem: string): boolean {
  const dn = normMerchant(debitItem);
  let cn = normMerchant(creditItem);
  if (cn.endsWith("refund")) cn = cn.slice(0, -"refund".length);
  if (cn.endsWith("reversal")) cn = cn.slice(0, -"reversal".length);
  cn = cn.trim();
  if (!dn || !cn) return false;
  if (dn === cn || dn.includes(cn) || cn.includes(dn)) return true;
  const debitWords = dn.split(" ");
  for (const cw of cn.split(" ")) {
    if (cw.length < 5) continue;
    for (const dw of debitWords) {
      if (dw.length >= 5 && cw.slice(0, 5) === dw.slice(0, 5)) return true;
    }
  }
  return false;
}

function dayNumber(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utc = Date.UTC(y, mo - 1, d);
  if (!Number.isFinite(utc)) return null;
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return Math.floor(utc / 86400000);
}

function inDateRange(date: string, from: string, to: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

type RowInfo = {
  row: ExpenseRow;
  index: number;
  key: string;
  account: string;
  isCredit: boolean;
  paise: number;
  meaning: MoneyMeaning;
};

function accountOf(row: ExpenseRow): string {
  return row.accountId || "default";
}

function rowKey(row: ExpenseRow, index: number): string {
  return row.id ? row.id : `row:${index}`;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Mirrors Go sortedEntryIndices: date asc, id asc (empty string first), original index asc.
function sortedEntries(list: RowInfo[]): RowInfo[] {
  return [...list].sort((a, b) => {
    const ad = a.row.date || "";
    const bd = b.row.date || "";
    if (ad !== bd) return compareText(ad, bd);
    const aid = a.row.id || "";
    const bid = b.row.id || "";
    if (aid !== bid) return compareText(aid, bid);
    return a.index - b.index;
  });
}

function sortIds(list: RowInfo[], inScope: (r: RowInfo) => boolean, inRange: (r: RowInfo) => boolean): string[] {
  return list
    .filter((r) => inScope(r) && inRange(r))
    .map((r) => r.key)
    .sort(compareText);
}

export function summarizeLedger(
  rows: ExpenseRow[],
  accounts: AccountInfo[],
  accountId: string,
  from: string,
  to: string,
): LedgerTotals {
  const scopeAll = !accountId || accountId === "all";
  const scopeAccount = scopeAll ? "all" : accountId;

  // 1. Analyze every live row across all dates and accounts before scoping.
  //    Mirrors Go ClassifyLedger: DeletedAt != "" skips the row.
  const all: RowInfo[] = [];
  rows.forEach((row, index) => {
    if (row.deletedAt) return;
    const isCredit = row.direction === "credit";
    all.push({
      row,
      index,
      key: rowKey(row, index),
      account: accountOf(row),
      isCredit,
      paise: row.paise,
      meaning: meaningOf(row),
    });
  });

  const spendingDebits = all.filter(
    (r) => !r.isCredit && r.meaning === "spending",
  );
  const refundCredits = all.filter(
    (r) =>
      r.isCredit && (r.meaning === "refund" || nonEmpty(r.row.matchedRefundTo)),
  );
  const settlementDebits = all.filter(
    (r) => !r.isCredit && r.meaning === "card_settlement",
  );
  const transferDebits = all.filter(
    (r) => !r.isCredit && r.meaning === "transfer",
  );
  const transferCredits = all.filter(
    (r) => r.isCredit && r.meaning === "transfer",
  );

  // Go sorts every entry list before matching: date asc, id asc, index asc.
  // Only matching refunds or card settlements requires chronological order.
  const spendingSorted = refundCredits.length || settlementDebits.length
    ? sortedEntries(spendingDebits) : spendingDebits;
  const refundsSorted = sortedEntries(refundCredits);
  const settlementsSorted = sortedEntries(settlementDebits);
  const transferDebitsSorted = sortedEntries(transferDebits);
  const transferCreditsSorted = sortedEntries(transferCredits);

  // 2. Refund matching uses three GLOBAL passes in Go order:
  //    Pass 1 explicit MatchedRefundTo, Pass 2 unique same reference,
  //    Pass 3 unique merchant match. Transactions stay in the same account.
  const remainingByDebit = new Map<RowInfo, number>();
  for (const d of spendingSorted) remainingByDebit.set(d, d.paise);
  const matchedRefundByDebit = new Map<RowInfo, number>();
  const matchedRefunds = new Set<RowInfo>();
  const recordRefund = (refund: RowInfo, debit: RowInfo) => {
    remainingByDebit.set(
      debit,
      (remainingByDebit.get(debit) ?? 0) - refund.paise,
    );
    matchedRefundByDebit.set(
      debit,
      (matchedRefundByDebit.get(debit) ?? 0) + refund.paise,
    );
    matchedRefunds.add(refund);
  };

  // Pass 1: explicit MatchedRefundTo (exact `d.row.id === target.trim()`).
  for (const c of refundsSorted) {
    if (matchedRefunds.has(c)) continue;
    const target = (c.row.matchedRefundTo || "").trim();
    if (!target) continue;
    for (const d of spendingSorted) {
      if (
        (d.row.id || "") === target &&
        d.account === c.account &&
        (remainingByDebit.get(d) ?? 0) >= c.paise
      ) {
        recordRefund(c, d);
        break;
      }
    }
  }

  // Pass 2: unique same-reference candidate (trimmed, case-insensitive).
  for (const c of refundsSorted) {
    if (matchedRefunds.has(c)) continue;
    const ref = (c.row.reference || "").trim();
    if (!ref) continue;
    const refLower = ref.toLowerCase();
    const candidates: RowInfo[] = [];
    for (const d of spendingSorted) {
      if (
        d.account !== c.account ||
        (remainingByDebit.get(d) ?? 0) < c.paise
      ) {
        continue;
      }
      if ((d.row.reference || "").trim().toLowerCase() === refLower) {
        candidates.push(d);
      }
    }
    if (candidates.length === 1) recordRefund(c, candidates[0]);
  }

  // Pass 3: unique merchant candidate (same account, remaining >= refund).
  for (const c of refundsSorted) {
    if (matchedRefunds.has(c)) continue;
    const candidates: RowInfo[] = [];
    for (const d of spendingSorted) {
      if (
        d.account !== c.account ||
        (remainingByDebit.get(d) ?? 0) < c.paise
      ) {
        continue;
      }
      if (refundMerchantMatches(d.row.item || "", c.row.item || "")) {
        candidates.push(d);
      }
    }
    if (candidates.length === 1) recordRefund(c, candidates[0]);
  }

  const uncertainRefunds = refundsSorted.filter((c) => !matchedRefunds.has(c));

  // 3. Card settlement review: build every valid (settlement, spending) pair,
  //    then greedily take pairs in Go's deterministic order.
  type MatchPair = { debit: RowInfo; other: RowInfo; dist: number };
  const settlementPairs: MatchPair[] = [];
  for (const s of settlementsSorted) {
    const sd = dayNumber(s.row.date || "");
    if (sd === null) continue;
    for (const p of spendingSorted) {
      if (s === p || s.paise !== p.paise) continue;
      const pd = dayNumber(p.row.date || "");
      if (pd === null) continue;
      const dist = Math.abs(sd - pd);
      if (dist > 45) continue;
      settlementPairs.push({ debit: s, other: p, dist });
    }
  }
  settlementPairs.sort((a, b) => {
    if (a.dist !== b.dist) return a.dist - b.dist;
    const aDDate = a.debit.row.date || "";
    const bDDate = b.debit.row.date || "";
    if (aDDate !== bDDate) return compareText(aDDate, bDDate);
    const aDID = a.debit.row.id || "";
    const bDID = b.debit.row.id || "";
    if (aDID !== bDID) return compareText(aDID, bDID);
    if (a.debit.index !== b.debit.index) return a.debit.index - b.debit.index;
    const aODate = a.other.row.date || "";
    const bODate = b.other.row.date || "";
    if (aODate !== bODate) return compareText(aODate, bODate);
    const aOID = a.other.row.id || "";
    const bOID = b.other.row.id || "";
    if (aOID !== bOID) return compareText(aOID, bOID);
    return a.other.index - b.other.index;
  });
  const usedSettlement = new Set<RowInfo>();
  const usedPurchase = new Set<RowInfo>();
  for (const pair of settlementPairs) {
    if (usedSettlement.has(pair.debit) || usedPurchase.has(pair.other)) continue;
    usedSettlement.add(pair.debit);
    usedPurchase.add(pair.other);
  }
  const unmatchedSettlements = settlementsSorted.filter(
    (s) => !usedSettlement.has(s),
  );

  // 4. Transfer review: build every valid (transfer debit, transfer credit)
  //    pair across different accounts, then greedily take pairs in Go order.
  const transferPairs: MatchPair[] = [];
  for (const d of transferDebitsSorted) {
    const dd = dayNumber(d.row.date || "");
    if (dd === null) continue;
    for (const c of transferCreditsSorted) {
      if (d.paise !== c.paise || d.account === c.account) continue;
      const cd = dayNumber(c.row.date || "");
      if (cd === null) continue;
      const dist = Math.abs(dd - cd);
      if (dist > 3) continue;
      transferPairs.push({ debit: d, other: c, dist });
    }
  }
  transferPairs.sort((a, b) => {
    if (a.dist !== b.dist) return a.dist - b.dist;
    const aDDate = a.debit.row.date || "";
    const bDDate = b.debit.row.date || "";
    if (aDDate !== bDDate) return compareText(aDDate, bDDate);
    const aDID = a.debit.row.id || "";
    const bDID = b.debit.row.id || "";
    if (aDID !== bDID) return compareText(aDID, bDID);
    if (a.debit.index !== b.debit.index) return a.debit.index - b.debit.index;
    const aODate = a.other.row.date || "";
    const bODate = b.other.row.date || "";
    if (aODate !== bODate) return compareText(aODate, bODate);
    const aOID = a.other.row.id || "";
    const bOID = b.other.row.id || "";
    if (aOID !== bOID) return compareText(aOID, bOID);
    return a.other.index - b.other.index;
  });
  const usedTransferDebit = new Set<RowInfo>();
  const usedTransferCredit = new Set<RowInfo>();
  for (const pair of transferPairs) {
    if (usedTransferDebit.has(pair.debit) || usedTransferCredit.has(pair.other)) {
      continue;
    }
    usedTransferDebit.add(pair.debit);
    usedTransferCredit.add(pair.other);
  }
  // Go only reports unmatched transfer DEBITS; unmatched credits are not flagged.
  const unmatchedTransferDebits = transferDebitsSorted.filter(
    (d) => !usedTransferDebit.has(d),
  );

  // 5. Scope summary output to the selected accounts and inclusive date range.
  const inScope = (r: RowInfo): boolean =>
    scopeAll || r.account === scopeAccount;
  const inRange = (r: RowInfo): boolean =>
    inDateRange(r.row.date, from, to);

  let hasOpening = false;
  let openingPaise = 0;
  for (const a of accounts || []) {
    if ((scopeAll || a.id === scopeAccount) && a.hasOpening) {
      hasOpening = true;
      openingPaise += a.openingPaise || 0;
    }
  }

  let grossDebitsPaise = 0;
  let excludedDebitsPaise = 0;
  let eligibleDebitsPaise = 0;
  let totalCreditsPaise = 0;
  let refundsPaise = 0;
  let transferPaise = 0;
  let investmentPaise = 0;
  let cashWithdrawalPaise = 0;
  let cardSettlementPaise = 0;
  let otherMovementPaise = 0;

  const scopedSpending: RowInfo[] = [];
  for (const r of all) {
    if (!inScope(r) || !inRange(r)) continue;
    if (r.isCredit) {
      totalCreditsPaise += r.paise;
      continue;
    }
    grossDebitsPaise += r.paise;
    if (r.meaning === "spending") {
      eligibleDebitsPaise += r.paise;
      scopedSpending.push(r);
      continue;
    }
    excludedDebitsPaise += r.paise;
    switch (r.meaning) {
      case "transfer":
        transferPaise += r.paise;
        break;
      case "investment":
        investmentPaise += r.paise;
        break;
      case "cash_withdrawal":
        cashWithdrawalPaise += r.paise;
        break;
      case "card_settlement":
        cardSettlementPaise += r.paise;
        break;
      case "other_movement":
        otherMovementPaise += r.paise;
        break;
      default:
        break;
    }
  }

  // Net consumption by original purchase category/month/day. Matched refunds
  // (even from another month) reduce the original purchase's bucket.
  const categoryTotals = new Map<string, number>();
  const monthlyTotals = new Map<string, number>();
  const dailyTotals = new Map<string, number>();
  const netPurchases: NonNullable<LedgerTotals["netPurchases"]> = [];
  for (const d of scopedSpending) {
    const refund = matchedRefundByDebit.get(d) ?? 0;
    refundsPaise += refund;
    const net = d.paise - refund;
    if (net > 0) netPurchases.push({ row: d.row, paise: net });
    const category = d.row.category;
    const month = (d.row.date || "").slice(0, 7);
    const date = d.row.date || "";
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + net);
    monthlyTotals.set(month, (monthlyTotals.get(month) ?? 0) + net);
    dailyTotals.set(date, (dailyTotals.get(date) ?? 0) + net);
  }

  const categories: [string, number][] = [...categoryTotals.entries()]
    .filter(([, paise]) => paise > 0)
    .sort((a, b) =>
      a[1] !== b[1] ? b[1] - a[1] : compareText(a[0], b[0]),
    );
  const monthly: [string, number][] = [...monthlyTotals.entries()]
    .filter(([, paise]) => paise > 0)
    .sort((a, b) => compareText(b[0], a[0]));
  const daily: Record<string, number> = {};
  for (const [date, paise] of [...dailyTotals.entries()].sort((a, b) =>
    compareText(a[0], b[0]),
  )) {
    if (paise !== 0) daily[date] = paise;
  }

  const netSpendPaise = eligibleDebitsPaise - refundsPaise;
  const closingPaise = hasOpening
    ? openingPaise + totalCreditsPaise - grossDebitsPaise
    : 0;

  const summary: SummaryResult = {
    accountId: scopeAll ? "all" : scopeAccount,
    hasOpening,
    openingPaise,
    closingPaise,
    grossDebitsPaise,
    excludedDebitsPaise,
    eligibleDebitsPaise,
    totalCreditsPaise,
    refundsPaise,
    netSpendPaise,
    cashOutflowPaise: grossDebitsPaise,
    cashInflowPaise: totalCreditsPaise,
    transferPaise,
    investmentPaise,
    cashWithdrawalPaise,
    cardSettlementPaise,
    otherMovementPaise,
  };

  const uncertainRefundIds = sortIds(uncertainRefunds, inScope, inRange);
  if (uncertainRefundIds.length > 0) {
    summary.uncertainRefundIds = uncertainRefundIds;
  }

  const unmatchedSettlementIds = sortIds(unmatchedSettlements, inScope, inRange);
  if (unmatchedSettlementIds.length > 0) {
    summary.unmatchedSettlementIds = unmatchedSettlementIds;
  }

  const unmatchedTransferIds = sortIds(
    unmatchedTransferDebits,
    inScope,
    inRange,
  );
  if (unmatchedTransferIds.length > 0) {
    summary.unmatchedTransferIds = unmatchedTransferIds;
  }

  return Object.defineProperty({ summary, categories, monthly, daily }, "netPurchases", {
    value: netPurchases, enumerable: false,
  });
}

export function netSpending(
  rows: ExpenseRow[],
  accountId: string,
  from: string,
  to: string,
): number {
  return summarizeLedger(rows, [], accountId, from, to).summary.netSpendPaise;
}

export type BillForecast = {
  label: string;
  category: string;
  expectedDate: string;
  paise: number;
  lastDate: string;
};

// Project a single unpaid cycle from three adjacent monthly charges. This is
// independent of ledger totals; it never creates a debit or a reminder.
export function forecastMonthlyBills(
  rows: ExpenseRow[], accountId: string, from: string, to: string,
): BillForecast[] {
  if (!/^\d{4}-\d{2}-01$/.test(from)) return [];
  const start = new Date(from + "T00:00:00Z");
  if (isNaN(start.getTime())) return [];
  const cycle = (offset: number, day: number) =>
    new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, day));
  const iso = (date: Date) => date.toISOString().slice(0,10);
  if (to !== iso(cycle(1,0))) return [];
  const months = [-3,-2,-1,0,1].map(i => iso(cycle(i,1)).slice(0,7));
  const days = months.map((_,i) => cycle(i-2,0).getUTCDate());
  const groups = new Map<string, ExpenseRow[][]>();
  const reversed = new Set<string>();
  for (const r of rows) {
    if (r.deletedAt || (accountId && accountId !== "all" && accountOf(r) !== accountId)) continue;
    if (r.direction === "credit") {
      if (r.matchedRefundTo) reversed.add(r.matchedRefundTo);
      continue;
    }
    const month = months.indexOf(r.date?.slice(0,7));
    if (month < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
        +r.date.slice(8) < 1 || +r.date.slice(8) > days[month]) continue;
    const merchant = r.merchantKey?.trim() || normMerchant(r.payee || r.item);
    if (!merchant || /^(upi(?: payment)?|unknown|payment|other|cash)$/i.test(merchant)) continue;
    const key = JSON.stringify([accountOf(r), merchant]);
    let group = groups.get(key);
    if (!group) groups.set(key,group = months.map(() => []));
    group[month].push(r);
  }
  const bills: BillForecast[] = [];
  const median = (a: number[]) => a.sort((x,y)=>x-y)[1];
  for (const group of groups.values()) {
    // If the selected month has no debit, project into that month instead.
    const target = group[3].length ? 4 : 3;
    if (group[target].length) continue;
    const history = group.slice(target-3,target);
    if (history.some(month => month.length !== 1)) continue;
    const paid = history.map(month => month[0]);
    const last = paid[2];
    const category = normCategory(last.category);
    if (!category || /^(other|personal transfer|refund|income|uncategorized)$/.test(category) ||
        paid.some(r => !isConsumptionRow(r) || r.needsReview || reversed.has(r.id || "") ||
          normCategory(r.category) !== category || !Number.isSafeInteger(r.paise) || r.paise <= 0)) continue;
    const paise = median(paid.map(r=>r.paise));
    const dates = paid.map(r=>+r.date.slice(8));
    const monthEnd = dates.every((day,i) => day === days[target-3+i]);
    if (Math.max(...dates)-Math.min(...dates)>5 ||
        paid.some(r=>Math.abs(r.paise-paise)>paise*0.15)) continue;
    const day = monthEnd ? days[target] : Math.min(days[target],median(dates));
    const raw = last.payee || last.item || "";
    const label = /[@/]|[0-9]{5,}|^(upi|neft|imps)\b/i.test(raw) ? last.category : raw;
    bills.push({label: label || last.category, category:last.category, paise,
      expectedDate:months[target]+"-"+String(day).padStart(2,"0"), lastDate:last.date});
  }
  return bills.sort((a,b)=>compareText(a.expectedDate,b.expectedDate) || b.paise-a.paise);
}
