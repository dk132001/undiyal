import {test} from "node:test";
import assert from "node:assert/strict";
import {categoryChanges,comparisonWindows,paydayAllowance} from "./monthReview.ts";

test("deduct today only once, protect tomorrow after overspending",()=>{
  assert.deepEqual(paydayAllowance(7500,2500,4),{allowance:2500,todayLeft:0,tomorrow:2500,shortfall:0});
  assert.deepEqual(paydayAllowance(7000,3000,4,1000),{allowance:2500,todayLeft:0,tomorrow:2000,shortfall:0});
  assert.deepEqual(paydayAllowance(9000,1000,4,500),{allowance:2500,todayLeft:1000,tomorrow:2500,shortfall:0});
});
test("shortfall never shows as spendable, no tomorrow on a daily plan",()=>{
  assert.deepEqual(paydayAllowance(-200,1000,1,100),{allowance:800,todayLeft:0,tomorrow:null,shortfall:300});
  assert.throws(()=>paydayAllowance(1000,0,0));
  assert.equal(paydayAllowance(101,0,3).todayLeft,33);
});
test("equivalent elapsed dates, year rollover, leap February and historical full months",()=>{
  assert.deepEqual(comparisonWindows("2026-01","2026-01-07"),{from:"2026-01-01",to:"2026-01-07",priorFrom:"2025-12-01",priorTo:"2025-12-07",sharedDays:7});
  assert.equal(comparisonWindows("2028-03","2028-03-30")?.to,"2028-03-29");
  assert.equal(comparisonWindows("2028-03","2028-03-31")?.to,"2028-03-31");
  assert.equal(comparisonWindows("2026-03","2026-12-03")?.priorTo,"2026-02-28");
  assert.equal(comparisonWindows("2027-01","2026-12-03"),null);
});
test("changes include new and disappearing categories and reconcile to the overall change",()=>{
  const diff=categoryChanges([["Movies",400],["Rent",750],["Fuel",110]],[["Fuel",120],["Rent",750],["Books",250]]);
  assert.deepEqual(diff.map(c=>c.difference),[400,-250,-10]);
  assert.equal(diff.reduce((s,c)=>s+c.difference,0),140);
});
