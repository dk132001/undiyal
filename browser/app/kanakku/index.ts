import { categorize, upiKey } from './categories.js';
import type { Batch, Row } from '../components/types';
export { upiKey };

type Engine = {text:(n:number)=>number;numbers:(n:number)=>number;memory:WebAssembly.Memory;classify:()=>void};
type Payment = { name:string;amount:number;category:string;inferred:string|false;date:string };
export function enrich(batch:Batch, w:Engine, names:string[]) {
 const rows = [...(batch.expenses||[]),...(batch.credits||[])];
 const payments: Payment[] = rows.map(r=>({name:r.originalNarration||r.item,amount:r.direction==="credit"?r.paise:-r.paise,date:r.date,category:"",inferred:false}));
 categorize(payments,new Map(),(reps:Payment[])=>brands(w,names,reps));
 rows.forEach((r,i)=>{
   const p=payments[i];
   if (!p.category || p.category==="Needs review" || p.category==="Other") return;
   if (r.category!=="Other" && !(r.direction==="credit" && r.category==="Income")) return;
   r.category=p.category==="Healthcare"?"Health":p.category;
   r.needsReview=!!p.inferred;
 });
}
export async function classifyStatement(batch:Batch){
 if (!batch.expenses?.length && !batch.credits?.length) return;
 const [binary,labels]=await Promise.all([fetch("/undiyal/kanakku.wasm"),fetch("/undiyal/merchants.txt")]);
 if(!binary.ok||!labels.ok) throw Error("Local merchant data unavailable");
 const {instance}=await WebAssembly.instantiate(await binary.arrayBuffer());
 const names=(await labels.text()).trim().split(/\r?\n/).map(line=>line.split("|")[0]);
 enrich(batch,instance.exports as unknown as Engine,names);
}
function brands(w:Engine, names:string[], rows:Payment[]) {
  const input = new TextEncoder().encode(
    rows
      .map((r) =>
        r.amount < 0 ? r.name.slice(0, 512).replaceAll("\0", " ") : "",
      )
      .join("\0"),
  );
  const base = w.text(input.length),
    out = w.numbers(rows.length);
  new Uint8Array(w.memory.buffer, base, input.length).set(input);
  w.classify();
  const result = Array.from(
    new Float64Array(w.memory.buffer, out, rows.length),
    (n) => names[n - 1],
  );
  new Uint8Array(w.memory.buffer, base, input.length).fill(0);
  return result;
}
