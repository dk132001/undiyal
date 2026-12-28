import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parsePdfLines, parseIciciPages,
  findDuplicates,
  findDuplicateCandidates,
  duplicateLookupKey,
  buildTotalsOnlyShare,
  type ExpenseRow,
} from "./input.ts";

describe("duplicate review index", () => {
  it("matches the saved-row predicate, including narration-only imports", () => {
    const saved: ExpenseRow = { item: "Example Store", merchantKey: "example", reference: "REF1",
      date: "2026-12-01", paise: 4500, category: "Groceries" };
    const keys = new Set([duplicateLookupKey(saved), duplicateLookupKey(saved, true)]);
    for (const patch of [
      { reference: " ref1 ", item: "different" }, { reference: "" , item: " example   store " },
      { reference: "new" }, { reference: "", item: "other" }, { accountId: "cash" },
      { date: "2026-12-02" }, { paise: 4400 }, { merchantKey: "another" }, { direction: "credit" },
    ]) {
      const incoming = { ...saved, ...patch };
      const expected = saved.merchantKey === incoming.merchantKey &&
        findDuplicateCandidates([saved], [incoming])[0].isDuplicate;
      assert.equal(keys.has(duplicateLookupKey(incoming)), expected, JSON.stringify(patch));
    }
  });
});

describe("parsePdfLines", () => {
  it("extracts DR/CR rows including Indian formats and reports omitted lines", () => {
    const rows = [
      "HDFC BANK STATEMENT",
      "Account No: XXXX9999",
      "25/12/2026 Metro Rail 65.50 DR 5000.00",
      "25-Dec-2026 UPI-SWIGGY INR 240.00 (Dr) 4760.00",
      "25/12/2026 Refund Rs. 100.00 CR 4860.00",
      "25/12/2026 Unmarked Row 50.00",
      "Opening Balance 5000.00",
      "   ",
    ];
    const res = parsePdfLines(rows);
    assert.equal(res.matched, 3);
    assert.equal(res.omitted, 4);
    assert.equal(res.omittedRows.length, 4);
    assert.match(res.csv, /^Date,Description,Amount,Type\n/);
    assert.match(res.csv, /"25\/12\/2026","Metro Rail","65\.50","DR"/);
    assert.match(res.csv, /"25-Dec-2026","UPI-SWIGGY","240\.00","Dr"/);
    assert.match(res.csv, /"25\/12\/2026","Refund","100\.00","CR"/);
    assert.ok(res.omittedRows.includes("25/12/2026 Unmarked Row 50.00"));
  });

  it("handles zero matched rows without throwing", () => {
    const res = parsePdfLines(["Scanned or non-matching line", "Total 500.00"]);
    assert.equal(res.matched, 0);
    assert.equal(res.omitted, 2);
  });

  it("extracts unmarked dated decimal rows when allowUnsigned is enabled", () => {
    const rows = [
      "Card Statement Dec 2026",
      "12/12/2026 SWIGGY BANGALORE 450.00",
      "14/12/2026 PAYMENT RECEIVED 5,000.00 Cr",
    ];
    const res = parsePdfLines(rows, true);
    assert.equal(res.matched, 2);
    assert.equal(res.omitted, 1);
    assert.match(res.csv, /"12\/12\/2026","SWIGGY BANGALORE","450\.00","DR"/);
    assert.match(res.csv, /"14\/12\/2026","PAYMENT RECEIVED","5,000\.00","Cr"/);
  });

  it("merges multi-line PDF narration before parsing", () => {
    const rows = [
      "15 Dec, 2026 UPI-BLINKIT",
      "GROCERIES BANGALORE 320.50",
    ];
    const res = parsePdfLines(rows, true);
    assert.equal(res.matched, 1);
    assert.match(res.csv, /"15 Dec 2026","UPI-BLINKIT GROCERIES BANGALORE","320\.50","DR"/);
  });

  it("skips B/F balance rows and separates transaction amount from running balance", () => {
    const rows = [
      "01-12-2026 B/F 101172.35",
      "01-12-2026 SMS CHG 12.00 101160.35",
      "01-12-2026 BANK/090936209144/UPIec7eaa 20000.00 121160.35",
    ];
    const res = parsePdfLines(rows, true);
    assert.equal(res.matched, 2);
    assert.equal(res.omitted, 1);
    assert.match(res.csv, /"01-12-2026","SMS CHG","12\.00","DR"/);
    assert.match(res.csv, /"01-12-2026","BANK\/090936209144\/UPIec7eaa","20000\.00","CR"/);
  });

  it("handles dated amount+balance rows even when narration is missing on that line", () => {
    const rows = [
      "01-12-2026 B/F 101172.35",
      "01-12-2026 12.00 101160.35",
    ];
    const res = parsePdfLines(rows, true);
    assert.equal(res.matched, 1);
    assert.match(res.csv, /"01-12-2026","Bank Transaction","12\.00","DR"/);
  });
});

describe("findDuplicates", () => {
  it("flags duplicates against saved ledger and within the same draft", () => {
    const existing: ExpenseRow[] = [
      { date: "2026-12-25", item: "Chai", category: "Food", paise: 2000 },
    ];
    const draft: ExpenseRow[] = [
      { date: "2026-12-25", item: "  chai  ", category: "Food", paise: 2000 },
      { date: "2026-12-25", item: "Metro", category: "Travel", paise: 6550 },
      { date: "2026-12-25", item: "Metro", category: "Travel", paise: 6550 },
    ];
    assert.deepEqual(findDuplicates(existing, draft), [true, false, true]);
  });
});

describe("findDuplicateCandidates", () => {
  it("keeps different accounts and different references distinct", () => {
    const existing: ExpenseRow[] = [
      {
        accountId: "acct_a",
        date: "2026-12-25",
        item: "Chai",
        category: "Food",
        paise: 2000,
        reference: "UTR100",
      },
    ];
    const draft: ExpenseRow[] = [
      // Same reference on Account B -> distinct
      {
        accountId: "acct_b",
        date: "2026-12-25",
        item: "Chai",
        category: "Food",
        paise: 2000,
        reference: "UTR100",
      },
      // Different reference on Account A -> distinct
      {
        accountId: "acct_a",
        date: "2026-12-25",
        item: "Chai",
        category: "Food",
        paise: 2000,
        reference: "UTR101",
      },
      // Same account + same reference -> duplicate candidate
      {
        accountId: "acct_a",
        date: "2026-12-25",
        item: "Chai",
        category: "Food",
        paise: 2000,
        reference: "UTR100",
      },
    ];
    const res = findDuplicateCandidates(existing, draft);
    assert.equal(res[0].isDuplicate, false);
    assert.equal(res[1].isDuplicate, false);
    assert.equal(res[2].isDuplicate, true);
  });
});

describe("buildTotalsOnlyShare", () => {
  it("includes only totals and budget status without identifiers", () => {
    const text = buildTotalsOnlyShare({
      periodLabel: "2026-12",
      netSpendPaise: 47000,
      grossDebitsPaise: 62000,
      excludedPaise: 10000,
      refundsPaise: 5000,
      budgetPaise: 45000,
      categories: [
        ["Groceries", 50000],
        ["Food", 2000],
      ],
    });
    assert.match(text, /Net Spend: ₹470/);
    assert.match(text, /₹20 over/);
    assert.doesNotMatch(text, /UTR|acct_|XXXX/);
  });
});
describe("ICICI columns",()=>{
 const header=["DATE","MODE**","PARTICULARS","DEPOSITS","WITHDRAWALS","BALANCE"].map((s,i)=>({s,x:[27,76,158,387,444,546][i]}));
 const cell=(x:number,s:string)=>({x,s});
 const start=[...header,cell(27,"01-04-2020"),cell(158,"B/F"),cell(548,"1,000.00"),cell(27,"02-04-2020"),cell(158,"UPI/"),cell(158,"Metro"),cell(470,"80.00"),cell(548,"920.00")];
 it("joins wrapped descriptions and checks balances across pages",()=>{
 const r=parseIciciPages([start,[...header,cell(27,"03-04-2020"),cell(158,"Refund"),cell(403,"30.00"),cell(548,"950.00")]]);
 assert.equal(r?.matched,2);assert.equal(r?.openingPaise,100000);assert.equal(r?.closingPaise,95000);
 assert.match(r!.csv,/UPI\/Metro","80.00","DR/);assert.match(r!.csv,/Refund","30.00","CR/);
 });
 it("blocks missing rows and incorrect balances",()=>{
 assert.throws(()=>parseIciciPages([start.slice(0,-1)]),/reconcile/);
 assert.throws(()=>parseIciciPages([[...start.slice(0,-1),cell(548,"999.00")]]),/reconcile/);
 });
});

