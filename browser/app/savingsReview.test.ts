import test from "node:test";
import assert from "node:assert/strict";
import {savingsReview} from "./savingsReview.ts";
import {summarizeLedger} from "./finance.ts";
const today="2026-12-29";
function payment(day:number,paise:number,category="Food"){
  return {row:{item:"Cafe",category,date:"2026-12-"+String(day).padStart(2,"0"),paise},paise};
}
const base=[payment(1,10000),payment(9,15000)];
const ok=[{category:"Food",paise:25000}];
test("two dates, lower median, excludes spikes, floors weekly target",()=>{
 const [idea]=savingsReview([...base,payment(20,90000)],ok,{},today);
 assert.deepEqual(idea,{category:"Food",count:2,days:2,base:25000,typical:10000,cut:2500,weekly:1200,excluded:1,span:9});
});
test("only reviewed flexible purchases, no future dates or duplicates on one day",()=>{
 for(const data of [[base[0]], [base[0],payment(1,15000)], [base[0],payment(30,15000)],
  [...base,{...base[0],row:{...base[0].row,needsReview:true}}]]){
  assert.deepEqual(savingsReview(data,ok,{},today),[]);
 }
 for(const kind of ["Fixed","Essential"])assert.deepEqual(savingsReview(base,ok,{Food:kind},today),[]);
 for(const category of ["Personal transfer","Rent","Investment","Other"]){
  assert.deepEqual(savingsReview([payment(1,10000,category),payment(9,15000,category)],[{category,paise:25000}],{[category]:"Flexible"},today),[]);
 }
});
test("match the actual net after later refund, isolate accounts and abstain on discrepancy",()=>{
 const rows=[{...base[0].row,id:"a"},base[1].row,{...base[1].row,accountId:"else"},
 {...payment(11,2000,"Refund").row,direction:"credit",matchedRefundTo:"a"}];
 const data=summarizeLedger(rows,[],"default","2026-12-01","2026-12-10");
 assert.equal(data.summary.netSpendPaise,23000);
 assert.deepEqual(savingsReview(data.netPurchases!,ok,{},today),[]);
 assert.equal(savingsReview(data.netPurchases!,[{category:"Food",paise:23000}],{},today)[0]?.cut,2300);
});
test("round down and cap at one typical purchase",()=>{
 const rows=Array.from({length:18},(_,i)=>payment(i+1,1599,"Hobby"));
 assert.equal(savingsReview(rows,[{category:"Hobby",paise:1599*18}],{Hobby:"Flexible"},today)[0].cut,1500);
});

test("wider history includes only confirmed flexible expenses",()=>{
 const rows=[...base,payment(10,11000,"Rent"),payment(12,9000,"Rent"),{...base[0],row:{...base[0].row,needsReview:true}}];
 assert.deepEqual(savingsReview(rows,null,{},today).map(i=>i.base),[25000]);
 assert.deepEqual(savingsReview(rows,null,{Food:"Fixed"},today),[]);
});
