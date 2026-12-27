import test from "node:test";
import assert from "node:assert/strict";
import { quickExpense, spokenCategory, voiceExamples } from "./quickExpense.ts";
test("deterministic INR preview without guessing uncertain amounts", () => {
  for (const [s, n] of [
    [voiceExamples.en, 5000],
    ["Paid ₹50.25 for tea", 5025],
    ["I spent twenty-five rupees on coffee", 2500],
  ] as const)
    assert.equal(quickExpense(s, "2026-12-27")?.paise, n);
  for (const s of [
    "I received ₹50 for tea",
    "I spent 50 on tea and 60 on fuel",
    "I spent 50 on tea yesterday",
    "I spent zero on tea",
    "I spent -50 on tea",
  ])
    assert.equal(quickExpense(s, "x"), null);
});
test("regional categories and exact custom rules", () => {
  for (const word of [
    "Groceries",
    "மளிகை",
    "किराना",
    "కిరాణా",
    "ದಿನಸಿ",
    "പലചരക്ക്",
    "মুদি",
    "કરિયાણું",
    "किराणा",
    "ਕਰਿਆਨਾ",
    "କିରାଣା",
  ])
    assert.equal(spokenCategory(word, ["Groceries"]), "Groceries");
  assert.equal(spokenCategory("மளிகை கடை", []), "Groceries");
  assert.equal(spokenCategory("Rental", ["Rent", "Rental"]), "Rental");
});
test("Tamil and Hindi single purchases preserve amounts offline", () => {
  for (const phrase of [
    voiceExamples.ta,
    voiceExamples.hi,
    "आज मैंने चाय पर ₹50 खर्च किए।",
    "நான் இன்று தேநீருக்கு ₹50 செலவு செய்தேன்.",
  ])
    assert.equal(quickExpense(phrase, "x")?.paise, 5000);
  assert.equal(
    quickExpense("நான் பெட்ரோலுக்கு ₹200 செலவு செய்தேன்", "x")?.category,
    "Fuel",
  );
  assert.equal(
    quickExpense("आज मैंने किराने पर २५० रुपये खर्च किए।", "x")?.paise,
    25000,
  );
});
