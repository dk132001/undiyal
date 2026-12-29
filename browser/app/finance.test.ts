import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MONEY_MEANINGS,
  autoMeaning,
  forecastMonthlyBills,
  isConsumptionRow,
  meaningLabel,
  meaningOf,
  netSpending,
  normalizeMeaning,
  summarizeLedger,
} from "./finance.ts";
import { isExcludedCategory, type AccountInfo, type ExpenseRow } from "./input.ts";

describe("monthly bill forecast", () => {
  const history: ExpenseRow[] = ["2027-12-31","2028-01-31","2028-02-29"].map((date,i) => ({
    date, id:String(i), item:"Stream", category:"Subscriptions", accountId:"one", paise:10000+i*100,
  }));
  const forecast=(rows:ExpenseRow[]) => forecastMonthlyBills(rows,"all","2028-02-01","2028-02-29");
  it("projects month-end through leap February using the median charge",()=>{
    assert.deepEqual(forecast(history),[{label:"Stream",category:"Subscriptions",paise:10100,lastDate:"2028-02-29",expectedDate:"2028-03-31"}]);
    assert.equal(forecastMonthlyBills(history,"one","2028-03-01","2028-03-31")[0].expectedDate,"2028-03-31");
    assert.equal(forecast([...history,{...history[2],date:"2028-03-31"}]).length,0);
  });
  it("rejects ambiguous cycles and movements",()=>{
    for(const patch of [{accountId:"two"},{direction:"credit"},{deletedAt:"today"},{needsReview:true},{meaning:"transfer"},{paise:25000},{date:"2028-01-09"}]){
      assert.deepEqual(forecast([history[0],{...history[1],...patch},history[2]]),[]);
    }
    assert.deepEqual(forecast([...history,history[0]]),[]);
    assert.deepEqual(forecast(history.map(r=>({...r,category:"Personal transfer"}))),[]);
  });
  it("exposes only positive scoped net purchases locally and omits reversed bills",()=>{
    const refund={...history[0],id:"r",date:"2028-03-01",category:"Refund",direction:"credit",matchedRefundTo:"2",paise:5000};
    const totals=summarizeLedger([...history,refund],[],"one","2028-02-01","2028-02-29");
    assert.deepEqual(totals.netPurchases,[{row:history[2],paise:5200}]);
    assert.equal(JSON.stringify(totals).includes("Stream"),false);
    assert.deepEqual(forecast([...history,refund]),[]);
  });
});

const noIds = (summary: { uncertainRefundIds?: string[]; unmatchedSettlementIds?: string[]; unmatchedTransferIds?: string[] }) => ({
  uncertain: summary.uncertainRefundIds ?? [],
  settlements: summary.unmatchedSettlementIds ?? [],
  transfers: summary.unmatchedTransferIds ?? [],
});

describe("money meaning helpers", () => {
  it("normalizes and labels all supported meanings", () => {
    assert.deepEqual(
      MONEY_MEANINGS.map((m) => m.value),
      [
        "spending",
        "refund",
        "income",
        "transfer",
        "cash_withdrawal",
        "investment",
        "card_settlement",
        "other_movement",
      ],
    );
    for (const item of MONEY_MEANINGS) {
      assert.ok(item.label.trim().length > 0);
      assert.equal(normalizeMeaning(item.value), item.value);
      assert.equal(meaningLabel(item.value), item.label);
    }
    assert.equal(normalizeMeaning(" Spending "), "spending");
    assert.equal(normalizeMeaning("cash withdrawal"), "cash_withdrawal");
    assert.equal(normalizeMeaning("card-settlement"), "card_settlement");
    assert.equal(normalizeMeaning("other movement"), "other_movement");
    assert.equal(normalizeMeaning("bogus"), "");
    assert.equal(normalizeMeaning(null), "");
    assert.equal(normalizeMeaning(undefined), "");
    assert.equal(meaningLabel("bogus"), "Unknown");
    assert.equal(meaningLabel(undefined), "Unknown");
  });

  it("derives auto meanings from category and direction only", () => {
    // Credit side
    assert.equal(autoMeaning("Refund", "credit"), "refund");
    assert.equal(autoMeaning("Food", "credit", "tx-1"), "refund");
    assert.equal(autoMeaning("Self Transfer", "credit"), "transfer");
    assert.equal(autoMeaning("Own Account Transfer", "credit"), "transfer");
    assert.equal(autoMeaning("Transfer", "credit"), "transfer");
    assert.equal(autoMeaning("Credit Card Payment", "credit"), "card_settlement");
    assert.equal(autoMeaning("Card Settlement", "credit"), "card_settlement");
    assert.equal(autoMeaning("Credit Bill", "credit"), "card_settlement");
    assert.equal(autoMeaning("SIP", "credit"), "investment");
    assert.equal(autoMeaning("Investments", "credit"), "investment");
    assert.equal(autoMeaning("ATM Withdrawal", "credit"), "cash_withdrawal");
    assert.equal(autoMeaning("Cash", "credit"), "cash_withdrawal");
    assert.equal(autoMeaning("Currency Exchange", "credit"), "other_movement");
    assert.equal(autoMeaning("Salary", "credit"), "income");
    assert.equal(autoMeaning("Food", "credit"), "income");

    // Debit side
    assert.equal(autoMeaning("Credit Bill", "debit"), "card_settlement");
    assert.equal(autoMeaning("Credit Card Bill", "debit"), "card_settlement");
    assert.equal(autoMeaning("Credit Card Payment", "debit"), "card_settlement");
    assert.equal(autoMeaning("Card Settlement", "debit"), "card_settlement");
    assert.equal(autoMeaning("Self Transfer", "debit"), "transfer");
    assert.equal(autoMeaning("Transfer", "debit"), "transfer");
    assert.equal(autoMeaning("Own Account Transfer", "debit"), "transfer");
    assert.equal(autoMeaning("Internal Transfer", "debit"), "transfer");
    assert.equal(autoMeaning("Investments", "debit"), "investment");
    assert.equal(autoMeaning("Investment", "debit"), "investment");
    assert.equal(autoMeaning("SIP", "debit"), "investment");
    assert.equal(autoMeaning("Mutual Fund", "debit"), "investment");
    assert.equal(autoMeaning("Stocks", "debit"), "investment");
    assert.equal(autoMeaning("Equity", "debit"), "investment");
    assert.equal(autoMeaning("PPF", "debit"), "investment");
    assert.equal(autoMeaning("NPS", "debit"), "investment");
    assert.equal(autoMeaning("Fixed Deposit", "debit"), "investment");
    assert.equal(autoMeaning("Recurring Deposit", "debit"), "investment");
    assert.equal(autoMeaning("Cash", "debit"), "cash_withdrawal");
    assert.equal(autoMeaning("Cash Withdrawal", "debit"), "cash_withdrawal");
    assert.equal(autoMeaning("ATM", "debit"), "cash_withdrawal");
    assert.equal(autoMeaning("ATM Withdrawal", "debit"), "cash_withdrawal");
    assert.equal(autoMeaning("Currency Exchange", "debit"), "other_movement");
    assert.equal(autoMeaning("Food", "debit"), "spending");
    assert.equal(autoMeaning("Food"), "spending");
    assert.equal(autoMeaning("Shopping", undefined), "spending");
  });

  it("prefers a valid explicit meaning and falls back to auto when unknown", () => {
    assert.equal(
      meaningOf({ category: "Investments", direction: "debit", meaning: "spending" }),
      "spending",
    );
    assert.equal(
      meaningOf({ category: "Food", direction: "debit", meaning: "transfer" }),
      "transfer",
    );
    assert.equal(
      meaningOf({ category: "Investments", direction: "debit", meaning: "not-a-meaning" }),
      "investment",
    );
    assert.equal(
      meaningOf({ category: "Food", direction: "debit", meaning: "" }),
      "spending",
    );
    assert.equal(
      meaningOf({ category: "Refund", direction: "credit", meaning: "income" }),
      "income",
    );
    assert.equal(
      meaningOf({ category: "Food", direction: "credit", matchedRefundTo: "abc" }),
      "refund",
    );
  });

  it("treats only debit spending as consumption", () => {
    assert.equal(isConsumptionRow({ category: "Food", direction: "debit", item: "Tea", date: "2026-12-01", paise: 100 }), true);
    assert.equal(isConsumptionRow({ category: "Food", direction: "debit", item: "Tea", date: "2026-12-01", paise: 100, meaning: "spending" }), true);
    assert.equal(isConsumptionRow({ category: "Food", direction: "credit", item: "Tea", date: "2026-12-01", paise: 100 }), false);
    assert.equal(isConsumptionRow({ category: "Food", direction: "credit", item: "Tea", date: "2026-12-01", paise: 100, meaning: "spending" }), false);
    assert.equal(isConsumptionRow({ category: "Self Transfer", direction: "debit", item: "Move", date: "2026-12-01", paise: 100 }), false);
    assert.equal(isConsumptionRow({ category: "Investments", direction: "debit", item: "SIP", date: "2026-12-01", paise: 100 }), false);
    assert.equal(isConsumptionRow({ category: "Food", direction: "debit", item: "Tea", date: "2026-12-01", paise: 100, meaning: "transfer" }), false);
  });

  it("excludes every non-consumption category in input.isExcludedCategory", () => {
    for (const cat of [
      "Credit Bill",
      "Self Transfer",
      "Currency Exchange",
      "Transfer",
      "Investments",
      "Investment",
      "SIP",
      "Cash",
      "Cash Withdrawal",
      "ATM",
      "ATM Withdrawal",
      "Card Settlement",
      "Credit Card Payment",
    ]) {
      assert.equal(isExcludedCategory(cat), true, cat);
    }
    for (const cat of ["Food", "Shopping", "Travel", "Rent", "Bills"]) {
      assert.equal(isExcludedCategory(cat), false, cat);
    }
  });
});

describe("summarizeLedger", () => {
  it("combined AGENTS fixture: cash flow separate from confirmed net consumption", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 5000000, hasOpening: true },
      { id: "card", name: "Card", hasOpening: false },
      { id: "savings", name: "Savings", hasOpening: false },
    ];
    const rows: ExpenseRow[] = [
      { id: "food-debit", accountId: "bank", date: "2026-12-05", item: "Lunch", category: "Food", direction: "debit", paise: 35000 },
      { id: "food-refund", accountId: "bank", date: "2026-12-07", item: "Lunch Refund", category: "Refund", direction: "credit", paise: 10000, matchedRefundTo: "food-debit" },
      { id: "transfer-out", accountId: "bank", date: "2026-12-10", item: "Self transfer", category: "Self Transfer", direction: "debit", paise: 1000000 },
      { id: "transfer-in", accountId: "savings", date: "2026-12-10", item: "Self transfer", category: "Self Transfer", direction: "credit", paise: 1000000 },
      { id: "atm-1", accountId: "bank", date: "2026-12-12", item: "ATM Withdrawal", category: "Cash Withdrawal", direction: "debit", paise: 200000 },
      { id: "sip-1", accountId: "bank", date: "2026-12-15", item: "Index SIP", category: "SIP", direction: "debit", paise: 500000 },
      { id: "card-purchase", accountId: "card", date: "2026-12-18", item: "Store", category: "Shopping", direction: "debit", paise: 150000 },
      { id: "bill-pay", accountId: "bank", date: "2026-12-20", item: "Credit Card Bill", category: "Credit Card Payment", direction: "debit", paise: 150000 },
    ];

    const result = summarizeLedger(rows, accounts, "all", "", "");
    const s = result.summary;

    assert.equal(s.accountId, "all");
    assert.equal(s.hasOpening, true);
    assert.equal(s.openingPaise, 5000000);
    assert.equal(s.totalCreditsPaise, 1010000);
    assert.equal(s.cashInflowPaise, 1010000);
    assert.equal(s.grossDebitsPaise, 2035000);
    assert.equal(s.cashOutflowPaise, 2035000);
    assert.equal(s.closingPaise, 3975000); // opening + credits - debits
    assert.equal(s.closingPaise, s.openingPaise + s.totalCreditsPaise - s.grossDebitsPaise);

    // Only the food purchase and card purchase are consumption; settlement is not double counted.
    assert.equal(s.eligibleDebitsPaise, 185000);
    assert.equal(s.excludedDebitsPaise, 1850000);
    assert.equal(s.refundsPaise, 10000);
    assert.equal(s.netSpendPaise, 175000);
    assert.equal(s.netSpendPaise, s.eligibleDebitsPaise - s.refundsPaise);

    assert.equal(s.transferPaise, 1000000);
    assert.equal(s.investmentPaise, 500000);
    assert.equal(s.cashWithdrawalPaise, 200000);
    assert.equal(s.cardSettlementPaise, 150000);
    assert.equal(s.otherMovementPaise, 0);

    const flags = noIds(s);
    assert.deepEqual(flags.uncertain, []);
    assert.deepEqual(flags.settlements, []);
    assert.deepEqual(flags.transfers, []);

    assert.deepEqual(result.categories, [
      ["Shopping", 150000],
      ["Food", 25000],
    ]);
    assert.deepEqual(result.monthly, [["2026-12", 175000]]);
    // The 10000 refund reduces the original Dec 5 purchase day, not the Dec 7 credit date.
    assert.deepEqual(result.daily, {
      "2026-12-05": 25000,
      "2026-12-18": 150000,
    });
    assert.equal(netSpending(rows, "all", "", ""), 175000);
  });

  it("allocates a cross-month refund to the original purchase period while cash flow stays on actual dates", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 100000, hasOpening: true },
    ];
    const rows: ExpenseRow[] = [
      { id: "jan-food", accountId: "bank", date: "2026-01-28", item: "Groceries", category: "Food", direction: "debit", paise: 35000 },
      { id: "feb-refund", accountId: "bank", date: "2026-02-02", item: "Groceries Refund", category: "Refund", direction: "credit", paise: 10000, matchedRefundTo: "jan-food" },
    ];

    const jan = summarizeLedger(rows, accounts, "all", "2026-01-01", "2026-01-31");
    assert.equal(jan.summary.grossDebitsPaise, 35000);
    assert.equal(jan.summary.cashOutflowPaise, 35000);
    assert.equal(jan.summary.eligibleDebitsPaise, 35000);
    assert.equal(jan.summary.refundsPaise, 10000);
    assert.equal(jan.summary.netSpendPaise, 25000);
    assert.equal(jan.summary.totalCreditsPaise, 0);
    assert.equal(jan.summary.cashInflowPaise, 0);
    assert.deepEqual(jan.categories, [["Food", 25000]]);
    assert.deepEqual(jan.monthly, [["2026-01", 25000]]);
    assert.deepEqual(jan.daily, { "2026-01-28": 25000 });

    const feb = summarizeLedger(rows, accounts, "all", "2026-02-01", "2026-02-28");
    assert.equal(feb.summary.grossDebitsPaise, 0);
    assert.equal(feb.summary.cashOutflowPaise, 0);
    assert.equal(feb.summary.eligibleDebitsPaise, 0);
    assert.equal(feb.summary.refundsPaise, 0);
    assert.equal(feb.summary.netSpendPaise, 0);
    assert.equal(feb.summary.totalCreditsPaise, 10000);
    assert.equal(feb.summary.cashInflowPaise, 10000);
    assert.deepEqual(feb.categories, []);
    assert.deepEqual(feb.monthly, []);
    assert.deepEqual(feb.daily, {});

    const all = summarizeLedger(rows, accounts, "", "", "");
    assert.equal(all.summary.accountId, "all");
    assert.equal(all.summary.cashOutflowPaise, 35000);
    assert.equal(all.summary.cashInflowPaise, 10000);
    assert.equal(all.summary.refundsPaise, 10000);
    assert.equal(all.summary.netSpendPaise, 25000);
    assert.deepEqual(all.categories, [["Food", 25000]]);
    assert.deepEqual(all.monthly, [["2026-01", 25000]]);
    assert.deepEqual(all.daily, { "2026-01-28": 25000 });
  });

  it("keeps ambiguous refunds, unmatched settlements and unmatched transfers for review", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 100000, hasOpening: true },
    ];
    const baseRows: ExpenseRow[] = [
      { id: "tea-1", accountId: "bank", date: "2026-12-01", item: "Tea", category: "Food", direction: "debit", paise: 5000 },
      { id: "tea-2", accountId: "bank", date: "2026-12-01", item: "Tea", category: "Food", direction: "debit", paise: 5000 },
      { id: "refund-1", accountId: "bank", date: "2026-12-02", item: "Tea Refund", category: "Refund", direction: "credit", paise: 2000 },
      { id: "settle-1", accountId: "bank", date: "2026-12-03", item: "Credit Card Payment", category: "Credit Card Payment", direction: "debit", paise: 30000 },
      { id: "transfer-1", accountId: "bank", date: "2026-12-04", item: "Self transfer", category: "Self Transfer", direction: "debit", paise: 50000 },
    ];

    const unresolved = summarizeLedger(baseRows, accounts, "all", "", "");
    assert.equal(unresolved.summary.eligibleDebitsPaise, 10000);
    assert.equal(unresolved.summary.excludedDebitsPaise, 80000);
    assert.equal(unresolved.summary.grossDebitsPaise, 90000);
    assert.equal(unresolved.summary.cashInflowPaise, 2000);
    assert.equal(unresolved.summary.cashOutflowPaise, 90000);
    assert.equal(unresolved.summary.refundsPaise, 0);
    assert.equal(unresolved.summary.netSpendPaise, 10000); // ambiguous refund is NOT subtracted
    assert.equal(unresolved.summary.transferPaise, 50000);
    assert.equal(unresolved.summary.cardSettlementPaise, 30000);
    assert.deepEqual(unresolved.summary.uncertainRefundIds, ["refund-1"]);
    assert.deepEqual(unresolved.summary.unmatchedSettlementIds, ["settle-1"]);
    assert.deepEqual(unresolved.summary.unmatchedTransferIds, ["transfer-1"]);
    assert.deepEqual(unresolved.categories, [["Food", 10000]]);
    assert.deepEqual(unresolved.daily, { "2026-12-01": 10000 });

    const linkedRows: ExpenseRow[] = baseRows.map((r) =>
      r.id === "refund-1" ? { ...r, matchedRefundTo: "tea-1" } : r,
    );
    const linked = summarizeLedger(linkedRows, accounts, "all", "", "");
    assert.equal(linked.summary.refundsPaise, 2000);
    assert.equal(linked.summary.netSpendPaise, 8000);
    assert.equal(linked.summary.eligibleDebitsPaise, 10000);
    assert.deepEqual(linked.summary.uncertainRefundIds ?? [], []);
    assert.deepEqual(linked.summary.unmatchedSettlementIds, ["settle-1"]);
    assert.deepEqual(linked.summary.unmatchedTransferIds, ["transfer-1"]);
    assert.deepEqual(linked.categories, [["Food", 8000]]);
    assert.deepEqual(linked.daily, { "2026-12-01": 8000 });
  });

  it("honors explicit meaning overrides and returns to auto when cleared", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 0, hasOpening: true },
    ];
    const overridden: ExpenseRow[] = [
      { id: "inv-1", accountId: "bank", date: "2026-12-05", item: "SIP", category: "Investments", direction: "debit", paise: 100000, meaning: "spending" },
      { id: "food-1", accountId: "bank", date: "2026-12-06", item: "Lunch", category: "Food", direction: "debit", paise: 20000, meaning: "transfer" },
    ];
    const over = summarizeLedger(overridden, accounts, "all", "", "");
    assert.equal(over.summary.eligibleDebitsPaise, 100000);
    assert.equal(over.summary.excludedDebitsPaise, 20000);
    assert.equal(over.summary.netSpendPaise, 100000);
    assert.equal(over.summary.transferPaise, 20000);
    assert.equal(over.summary.investmentPaise, 0);
    assert.deepEqual(over.categories, [["Investments", 100000]]);
    assert.deepEqual(over.monthly, [["2026-12", 100000]]);
    assert.deepEqual(over.daily, { "2026-12-05": 100000 });
    assert.deepEqual(over.summary.unmatchedTransferIds, ["food-1"]);

    const cleared: ExpenseRow[] = overridden.map(({ meaning: _meaning, ...row }) => row);
    const auto = summarizeLedger(cleared, accounts, "all", "", "");
    assert.equal(auto.summary.eligibleDebitsPaise, 20000);
    assert.equal(auto.summary.excludedDebitsPaise, 100000);
    assert.equal(auto.summary.netSpendPaise, 20000);
    assert.equal(auto.summary.transferPaise, 0);
    assert.equal(auto.summary.investmentPaise, 100000);
    assert.deepEqual(auto.categories, [["Food", 20000]]);
    assert.deepEqual(auto.monthly, [["2026-12", 20000]]);
    assert.deepEqual(auto.daily, { "2026-12-06": 20000 });
    assert.deepEqual(auto.summary.unmatchedTransferIds ?? [], []);

    // Unknown explicit values fall back to auto as well.
    const unknown = summarizeLedger(
      overridden.map((r) => ({ ...r, meaning: "nonsense" })),
      accounts,
      "all",
      "",
      "",
    );
    assert.equal(unknown.summary.netSpendPaise, 20000);
    assert.equal(unknown.summary.investmentPaise, 100000);
  });

  it("scopes accounts and dates without changing global matching or merging cash flow with consumption", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 1000000, hasOpening: true },
      { id: "card", name: "Card", hasOpening: false },
    ];
    const rows: ExpenseRow[] = [
      { id: "b-food-jan", accountId: "bank", date: "2026-01-10", item: "Cafe", category: "Food", direction: "debit", paise: 10000 },
      { id: "b-cardbill-jan", accountId: "bank", date: "2026-01-20", item: "Card Bill", category: "Credit Card Payment", direction: "debit", paise: 20000 },
      { id: "b-salary-jan", accountId: "bank", date: "2026-01-25", item: "Salary", category: "Income", direction: "credit", paise: 100000 },
      { id: "b-food-feb", accountId: "bank", date: "2026-02-02", item: "Cafe", category: "Food", direction: "debit", paise: 5000 },
      { id: "c-shopping-jan", accountId: "card", date: "2026-01-15", item: "Store", category: "Shopping", direction: "debit", paise: 20000 },
      { id: "c-refund-feb", accountId: "card", date: "2026-02-03", item: "Store Refund", category: "Refund", direction: "credit", paise: 3000, matchedRefundTo: "c-shopping-jan" },
    ];

    const all = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(all.summary.accountId, "all");
    assert.equal(all.summary.hasOpening, true);
    assert.equal(all.summary.openingPaise, 1000000);
    assert.equal(all.summary.grossDebitsPaise, 55000);
    assert.equal(all.summary.cashOutflowPaise, 55000);
    assert.equal(all.summary.totalCreditsPaise, 103000);
    assert.equal(all.summary.cashInflowPaise, 103000);
    assert.equal(all.summary.eligibleDebitsPaise, 35000);
    assert.equal(all.summary.excludedDebitsPaise, 20000);
    assert.equal(all.summary.cardSettlementPaise, 20000);
    assert.equal(all.summary.refundsPaise, 3000);
    assert.equal(all.summary.netSpendPaise, 32000);
    assert.equal(all.summary.closingPaise, 1048000);
    assert.deepEqual(all.categories, [
      ["Shopping", 17000],
      ["Food", 15000],
    ]);
    assert.deepEqual(all.monthly, [
      ["2026-02", 5000],
      ["2026-01", 27000],
    ]);
    assert.deepEqual(all.daily, {
      "2026-01-10": 10000,
      "2026-01-15": 17000,
      "2026-02-02": 5000,
    });
    const allFlags = noIds(all.summary);
    assert.deepEqual(allFlags.uncertain, []);
    assert.deepEqual(allFlags.settlements, []);
    assert.deepEqual(allFlags.transfers, []);

    // Bank only: card bill is still excluded cash outflow; it matches the card
    // purchase globally, so it is not flagged as an unmatched settlement.
    const bank = summarizeLedger(rows, accounts, "bank", "", "");
    assert.equal(bank.summary.accountId, "bank");
    assert.equal(bank.summary.hasOpening, true);
    assert.equal(bank.summary.openingPaise, 1000000);
    assert.equal(bank.summary.grossDebitsPaise, 35000);
    assert.equal(bank.summary.cashOutflowPaise, 35000);
    assert.equal(bank.summary.totalCreditsPaise, 100000);
    assert.equal(bank.summary.cashInflowPaise, 100000);
    assert.equal(bank.summary.eligibleDebitsPaise, 15000);
    assert.equal(bank.summary.excludedDebitsPaise, 20000);
    assert.equal(bank.summary.cardSettlementPaise, 20000);
    assert.equal(bank.summary.refundsPaise, 0);
    assert.equal(bank.summary.netSpendPaise, 15000);
    assert.equal(bank.summary.closingPaise, 1065000);
    assert.deepEqual(bank.categories, [["Food", 15000]]);
    assert.deepEqual(bank.monthly, [
      ["2026-02", 5000],
      ["2026-01", 10000],
    ]);
    assert.deepEqual(bank.daily, {
      "2026-01-10": 10000,
      "2026-02-02": 5000,
    });
    assert.deepEqual(noIds(bank.summary).settlements, []);

    // Card only: purchase is consumption in January; February refund reduces it.
    const card = summarizeLedger(rows, accounts, "card", "", "");
    assert.equal(card.summary.accountId, "card");
    assert.equal(card.summary.hasOpening, false);
    assert.equal(card.summary.openingPaise, 0);
    assert.equal(card.summary.closingPaise, 0);
    assert.equal(card.summary.grossDebitsPaise, 20000);
    assert.equal(card.summary.cashOutflowPaise, 20000);
    assert.equal(card.summary.totalCreditsPaise, 3000);
    assert.equal(card.summary.cashInflowPaise, 3000);
    assert.equal(card.summary.eligibleDebitsPaise, 20000);
    assert.equal(card.summary.excludedDebitsPaise, 0);
    assert.equal(card.summary.refundsPaise, 3000);
    assert.equal(card.summary.netSpendPaise, 17000);
    assert.deepEqual(card.categories, [["Shopping", 17000]]);
    assert.deepEqual(card.monthly, [["2026-01", 17000]]);
    assert.deepEqual(card.daily, { "2026-01-15": 17000 });

    // January only across all accounts: February refund and salary stay out of cash flow
    // but the matched refund still reduces January consumption.
    const jan = summarizeLedger(rows, accounts, "all", "2026-01-01", "2026-01-31");
    assert.equal(jan.summary.grossDebitsPaise, 50000);
    assert.equal(jan.summary.cashOutflowPaise, 50000);
    assert.equal(jan.summary.totalCreditsPaise, 100000);
    assert.equal(jan.summary.cashInflowPaise, 100000);
    assert.equal(jan.summary.eligibleDebitsPaise, 30000);
    assert.equal(jan.summary.excludedDebitsPaise, 20000);
    assert.equal(jan.summary.refundsPaise, 3000);
    assert.equal(jan.summary.netSpendPaise, 27000);
    assert.equal(jan.summary.closingPaise, 1050000);
    assert.deepEqual(jan.categories, [
      ["Shopping", 17000],
      ["Food", 10000],
    ]);
    assert.deepEqual(jan.monthly, [["2026-01", 27000]]);
    assert.deepEqual(jan.daily, {
      "2026-01-10": 10000,
      "2026-01-15": 17000,
    });

    // February only: refund is cash inflow on its date but no consumption reduction
    // is recognized because its original purchase is outside the selected range.
    const feb = summarizeLedger(rows, accounts, "all", "2026-02-01", "2026-02-28");
    assert.equal(feb.summary.grossDebitsPaise, 5000);
    assert.equal(feb.summary.cashOutflowPaise, 5000);
    assert.equal(feb.summary.totalCreditsPaise, 3000);
    assert.equal(feb.summary.cashInflowPaise, 3000);
    assert.equal(feb.summary.eligibleDebitsPaise, 5000);
    assert.equal(feb.summary.excludedDebitsPaise, 0);
    assert.equal(feb.summary.refundsPaise, 0);
    assert.equal(feb.summary.netSpendPaise, 5000);
    assert.equal(feb.summary.closingPaise, 998000);
    assert.deepEqual(feb.categories, [["Food", 5000]]);
    assert.deepEqual(feb.monthly, [["2026-02", 5000]]);
    assert.deepEqual(feb.daily, { "2026-02-02": 5000 });
  });

  it("ignores deleted rows, handles missing ids, partial refunds and tie ordering", () => {
    const accounts: AccountInfo[] = [
      { id: "a", name: "A", openingPaise: 0, hasOpening: true },
      { id: "b", name: "B", hasOpening: false },
    ];
    const rows: ExpenseRow[] = [
      { accountId: "a", date: "2026-12-10", item: "Books", category: "Shopping", direction: "debit", paise: 10000 },
      { accountId: "a", date: "2026-12-11", item: "Books", category: "Education", direction: "debit", paise: 10000 },
      { id: "deleted-1", accountId: "a", date: "2026-12-12", item: "Books", category: "Shopping", direction: "debit", paise: 99999, deletedAt: "2026-12-13T00:00:00Z" },
      // No ids on the purchases, so merchant matching sees two candidates and stays ambiguous.
      { id: "refund-part", accountId: "a", date: "2026-12-14", item: "Books Refund", category: "Refund", direction: "credit", paise: 4000 },
    ];
    // Without an explicit link, the two "Books" rows plus refund are processed in row order:
    // merchant matching sees 2 candidates, so the refund is ambiguous and not subtracted.
    const ambiguous = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(ambiguous.summary.grossDebitsPaise, 20000); // deleted row excluded
    const flags = noIds(ambiguous.summary);
    assert.equal(flags.uncertain.length, 1);
    assert.equal(ambiguous.summary.netSpendPaise, 20000);

    // Explicit linked partial refunds reduce the original purchase across two credits,
    // and rows without ids participate without crashing.
    const linkedRows: ExpenseRow[] = [
      { id: "p1", accountId: "a", date: "2026-12-10", item: "Books", category: "Shopping", direction: "debit", paise: 10000 },
      { accountId: "a", date: "2026-12-11", item: "Books", category: "Education", direction: "debit", paise: 10000 },
      { id: "r1", accountId: "a", date: "2026-12-12", item: "Books Refund", category: "Refund", direction: "credit", paise: 4000, matchedRefundTo: "p1" },
      { id: "r2", accountId: "a", date: "2026-12-13", item: "Books Refund", category: "Refund", direction: "credit", paise: 3000, matchedRefundTo: "p1" },
    ];
    const partial = summarizeLedger(linkedRows, accounts, "all", "", "");
    assert.equal(partial.summary.eligibleDebitsPaise, 20000);
    assert.equal(partial.summary.refundsPaise, 7000);
    assert.equal(partial.summary.netSpendPaise, 13000);
    assert.deepEqual(partial.categories, [
      ["Education", 10000],
      ["Shopping", 3000],
    ]);
    assert.deepEqual(noIds(partial.summary).uncertain, []);

    // Tie on spend: category order ascending by category name.
    const tie = summarizeLedger(
      [
        { id: "t1", accountId: "a", date: "2026-12-01", item: "Z", category: "Zeta", direction: "debit", paise: 5000 },
        { id: "t2", accountId: "a", date: "2026-12-01", item: "A", category: "Alpha", direction: "debit", paise: 5000 },
      ],
      accounts,
      "all",
      "",
      "",
    );
    assert.deepEqual(tie.categories, [
      ["Alpha", 5000],
      ["Zeta", 5000],
    ]);
  });

  it("matches refunds with Go's global pass order (explicit link before reference/merchant)", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 0, hasOpening: true },
    ];
    const rows: ExpenseRow[] = [
      { id: "d1", accountId: "bank", date: "2026-01-01", item: "Books", category: "Books", direction: "debit", paise: 10000, reference: "REF1" },
      { id: "d2", accountId: "bank", date: "2026-01-05", item: "Pens", category: "Pens", direction: "debit", paise: 10000, reference: "REF2" },
      { id: "r1", accountId: "bank", date: "2026-01-02", item: "Books Refund", category: "Refund", direction: "credit", paise: 5000, reference: "REF1" },
      { id: "r2", accountId: "bank", date: "2026-01-03", item: "Books Refund", category: "Refund", direction: "credit", paise: 6000, matchedRefundTo: "d1" },
    ];
    const res = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(res.summary.eligibleDebitsPaise, 20000);
    assert.equal(res.summary.refundsPaise, 6000);
    assert.equal(res.summary.netSpendPaise, 14000);
    assert.equal(res.summary.totalCreditsPaise, 11000);
    assert.equal(res.summary.cashInflowPaise, 11000);
    assert.deepEqual(res.summary.uncertainRefundIds, ["r1"]);
    assert.deepEqual(noIds(res.summary).settlements, []);
    assert.deepEqual(res.categories, [
      ["Pens", 10000],
      ["Books", 4000],
    ]);
    assert.deepEqual(res.monthly, [["2026-01", 14000]]);
    assert.deepEqual(res.daily, {
      "2026-01-01": 4000,
      "2026-01-05": 10000,
    });
  });

  it("settlement matching greedily uses globally sorted pairs instead of input order", () => {
    const accounts: AccountInfo[] = [
      { id: "bank", name: "Bank", openingPaise: 0, hasOpening: true },
      { id: "card", name: "Card", hasOpening: false },
    ];
    const rows: ExpenseRow[] = [
      // Input order would let sA steal pX (dist 2); global sorting pairs sB-pX (dist 0)
      // and leaves sA with pY (dist 44, still within 45 days).
      { id: "sA", accountId: "bank", date: "2026-02-27", item: "Card Bill A", category: "Credit Bill", direction: "debit", paise: 10000 },
      { id: "sB", accountId: "bank", date: "2026-03-01", item: "Card Bill B", category: "Credit Bill", direction: "debit", paise: 10000 },
      { id: "pX", accountId: "card", date: "2026-03-01", item: "Shop X", category: "Shopping", direction: "debit", paise: 10000 },
      { id: "pY", accountId: "card", date: "2026-01-14", item: "Shop Y", category: "Shopping", direction: "debit", paise: 10000 },
    ];
    const res = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(res.summary.eligibleDebitsPaise, 20000);
    assert.equal(res.summary.excludedDebitsPaise, 20000);
    assert.equal(res.summary.cardSettlementPaise, 20000);
    assert.equal(res.summary.grossDebitsPaise, 40000);
    assert.equal(res.summary.netSpendPaise, 20000);
    assert.deepEqual(noIds(res.summary).settlements, []);
    assert.deepEqual(res.categories, [["Shopping", 20000]]);
  });

  it("transfer matching picks the globally closest debit/credit pair", () => {
    const accounts: AccountInfo[] = [
      { id: "A", name: "A" },
      { id: "B", name: "B" },
    ];
    const rows: ExpenseRow[] = [
      // Input order would pair dA-cX (dist 1) and leave dB; global sorting pairs dB-cX (dist 0).
      { id: "dA", accountId: "A", date: "2026-03-01", item: "Move", category: "Self Transfer", direction: "debit", paise: 50000 },
      { id: "dB", accountId: "A", date: "2026-03-02", item: "Move", category: "Self Transfer", direction: "debit", paise: 50000 },
      { id: "cX", accountId: "B", date: "2026-03-02", item: "Move", category: "Self Transfer", direction: "credit", paise: 50000 },
    ];
    const res = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(res.summary.eligibleDebitsPaise, 0);
    assert.equal(res.summary.excludedDebitsPaise, 100000);
    assert.equal(res.summary.transferPaise, 100000);
    assert.equal(res.summary.grossDebitsPaise, 100000);
    assert.equal(res.summary.totalCreditsPaise, 50000);
    assert.equal(res.summary.cashOutflowPaise, 100000);
    assert.equal(res.summary.cashInflowPaise, 50000);
    assert.equal(res.summary.netSpendPaise, 0);
    assert.deepEqual(res.summary.unmatchedTransferIds, ["dA"]);
    assert.deepEqual(res.categories, []);
  });

  it("does not flag unmatched transfer credits (Go parity)", () => {
    const accounts: AccountInfo[] = [{ id: "B", name: "B" }];
    const rows: ExpenseRow[] = [
      { id: "cOrphan", accountId: "B", date: "2026-03-02", item: "Move", category: "Self Transfer", direction: "credit", paise: 40000 },
    ];
    const res = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(res.summary.eligibleDebitsPaise, 0);
    assert.equal(res.summary.grossDebitsPaise, 0);
    assert.equal(res.summary.totalCreditsPaise, 40000);
    assert.equal(res.summary.cashInflowPaise, 40000);
    assert.equal(res.summary.netSpendPaise, 0);
    assert.deepEqual(res.summary.unmatchedTransferIds ?? [], []);
  });

  it("sorts uncertain refund IDs lexicographically by string key", () => {
    const accounts: AccountInfo[] = [{ id: "bank", name: "Bank" }];
    const rows: ExpenseRow[] = [
      { id: "r2", accountId: "bank", date: "2026-12-01", item: "Refund A", category: "Refund", direction: "credit", paise: 1000 },
      { id: "r10", accountId: "bank", date: "2026-12-02", item: "Refund B", category: "Refund", direction: "credit", paise: 1000 },
      { id: "r1", accountId: "bank", date: "2026-12-03", item: "Refund C", category: "Refund", direction: "credit", paise: 1000 },
      { id: "r0b", accountId: "bank", date: "2026-12-04", item: "Refund D", category: "Refund", direction: "credit", paise: 1000 },
    ];
    const res = summarizeLedger(rows, accounts, "all", "", "");
    assert.equal(res.summary.refundsPaise, 0);
    assert.equal(res.summary.netSpendPaise, 0);
    assert.deepEqual(res.summary.uncertainRefundIds, ["r0b", "r1", "r10", "r2"]);
  });
});
