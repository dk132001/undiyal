import test from "node:test";
import assert from "node:assert/strict";
import { paise, windowFor, estimate, unpaidBefore } from "./afford.ts";
import { rupeesToPaise } from "./setup.ts";
test("Indian grouping is strict and exact", () => {
  assert.equal(paise("1,23,456.09"), 12345609);
  assert.equal(rupeesToPaise("25,000"), 2500000);
  for (const bad of ["1,2,345", "2,000,00", "1,,000", "1,000.009"])
    assert.equal(paise(bad), null);
});
test("monthly payday clamps independently and starts on payday", () => {
  assert.deepEqual(windowFor("monthly", "2028-02-29", "31", ""), {
    start: "2028-02-29",
    next: "2028-03-31",
    days: 31,
  });
  assert.equal(windowFor("monthly", "2027-02-27", "31", "")?.days, 1);
  assert.equal(
    windowFor("monthly", "2026-12-29", "28", "")?.next,
    "2027-01-28",
  );
  assert.equal(windowFor("monthly", "2026-12-29", "", ""), null);
});
test("weekly, daily and irregular periods need valid dates", () => {
  assert.equal(
    windowFor("weekly", "2026-12-31", "2026-12-28", "")?.next,
    "2027-01-04",
  );
  assert.equal(windowFor("daily", "2026-12-31", "", "")?.days, 1);
  assert.equal(
    windowFor("irregular", "2026-12-31", "2026-12-20", "2026-12-31"),
    null,
  );
  assert.equal(
    windowFor("irregular", "2026-12-31", "2026-12-20", "2027-01-02")?.days,
    2,
  );
});
test("unpaid and overdue commitments count once, exclude payday", () => {
  const bills = [
    { dueDate: "2026-10-12", paise: 4500 },
    { dueDate: "2026-12-01", paid: true, paise: 300 },
    { dueDate: "2027-01-01", paise: 800 },
  ];
  assert.equal(unpaidBefore(bills, "2027-01-01"), 4500);
  assert.deepEqual(estimate("1,000", "100", 50000, 4500, 3), {
    room: 35500,
    daily: 11833,
  });
  assert.equal(estimate("", "100", 0, 0, 2), null);
  assert.deepEqual(estimate("0", "0", 200, 100, 2), { room: -300, daily: 0 });
});
