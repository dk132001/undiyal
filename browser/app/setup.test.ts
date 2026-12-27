import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETUP,
  SAVINGS_PCT,
  SPEND_PCT,
  BUFFER_PCT,
  dailyIncomePaise,
  dailyLimitPaise,
  monthlyIncomePaise,
  normalizeSetup,
  planForToday,
  rupeesToPaise,
  suggestedBudgetPaise,
  type Setup,
} from "./setup.ts";

describe("setup profile", () => {
  it("normalises missing and invalid fields to safe defaults", () => {
    assert.deepEqual(normalizeSetup(null), DEFAULT_SETUP);
    const n = normalizeSetup({
      onboarded: true,
      language: "xx" as never,
      talkLang: "bn",
      incomeCycle: "weekly" as never,
      incomePaise: -5,
      payDays: 40,
      addMethod: "telepathy" as never,
    });
    assert.equal(n.language, "en");
    assert.equal(n.talkLang, "bn");
    assert.equal(n.incomeCycle, "daily");
    assert.equal(n.incomePaise, 0);
    assert.equal(n.payDays, 30);
    assert.equal(n.addMethod, "tour");
    assert.equal(n.onboarded, true);
  });

  it("accepts all 11 talk languages while UI stays in the six translated ones", () => {
    for (const code of ["en", "ta", "hi", "te", "kn", "ml", "bn", "gu", "mr", "pa", "od"]) {
      const s = normalizeSetup({ language: "en", talkLang: code as never });
      assert.equal(s.talkLang, code);
    }
    const extraUi = normalizeSetup({ language: "bn" as never, talkLang: "en" });
    assert.equal(extraUi.language, "en");
  });
});

describe("salary plan", () => {
  it("converts daily salary to a monthly income using pay days", () => {
    assert.equal(monthlyIncomePaise({ incomeCycle: "daily", incomePaise: 100000, payDays: 26 }), 2600000);
    assert.equal(monthlyIncomePaise({ incomeCycle: "monthly", incomePaise: 4500000, payDays: 26 }), 4500000);
    assert.equal(monthlyIncomePaise({ incomeCycle: "daily", incomePaise: 0, payDays: 30 }), 0);
  });

  it("suggests a 70/20/10 split", () => {
    assert.equal(SPEND_PCT + SAVINGS_PCT + BUFFER_PCT, 100);
    assert.equal(suggestedBudgetPaise(3000000), 2100000);
    assert.equal(suggestedBudgetPaise(100), 70);
    assert.equal(suggestedBudgetPaise(0), 0);
  });

  it("splits the monthly limit across the actual days in the month", () => {
    assert.equal(dailyLimitPaise(3100000, "2026-12"), 100000);
    assert.equal(dailyLimitPaise(2800000, "2026-02"), 100000);
    assert.equal(dailyLimitPaise(0, "2026-12"), 0);
  });

  it("derives a per-day income for monthly earners", () => {
    const s: Pick<Setup, "incomeCycle" | "incomePaise" | "payDays"> = {
      incomeCycle: "monthly",
      incomePaise: 3000000,
      payDays: 30,
    };
    assert.equal(dailyIncomePaise(s, "2026-12"), 100000);
    assert.equal(dailyIncomePaise({ ...s, incomeCycle: "daily", incomePaise: 80000 }, "2026-12"), 80000);
  });

  it("tracks today's spend against today's limit and never counts other days", () => {
    const rows = [
      { date: "2026-12-26", paise: 5000 },
      { date: "2026-12-26", paise: 12000 },
      { date: "2026-12-25", paise: 99000 },
    ];
    const plan = planForToday(rows, 3100000, "2026-12", "2026-12-26");
    assert.deepEqual(plan, { dailyLimitPaise: 100000, spentTodayPaise: 17000, leftTodayPaise: 83000 });
    const over = planForToday([{ date: "2026-12-26", paise: 120000 }], 3100000, "2026-12", "2026-12-26");
    assert.equal(over.leftTodayPaise, -20000);
    const otherMonth = planForToday(rows, 3100000, "2026-11", "2026-12-26");
    assert.equal(otherMonth.spentTodayPaise, 0);
  });

  it("parses rupee inputs into positive paise safely", () => {
    assert.equal(rupeesToPaise("1000"), 100000);
    assert.equal(rupeesToPaise(" 12.5 "), 1250);
    assert.equal(rupeesToPaise(""), 0);
    assert.equal(rupeesToPaise("-10"), 0);
    assert.equal(rupeesToPaise("abc"), 0);
  });
});
