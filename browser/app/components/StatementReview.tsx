import type { Row } from "./types";

export function StatementReview({rows, credits}:{rows:Row[];credits:Row[]}) {
 const cats=new Map<string,number>(),months=new Map<string,number>();
 let pending=0,unknown=0,withdrawals=0;
 rows.forEach(r=>{
   withdrawals+=r.paise;
   if(r.needsReview || r.category==="Other"){
     pending++;
     if(r.category==="Other")unknown++;
   } else cats.set(r.category,(cats.get(r.category)||0)+r.paise);
   const m=r.date.slice(0,7);
   months.set(m,(months.get(m)||0)+r.paise);
 });
 const money=(p:number)=>(p/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
 const ranked=(m:Map<string,number>)=>[...m].sort((a,b)=>b[1]-a[1]);
 const peak=ranked(months)[0];
 return <div style={{lineHeight:1.6,fontSize:13}}>
 <strong>{rows.length} withdrawals · {money(withdrawals)}</strong> · {credits.length} deposits · {money(credits.reduce((s,r)=>s+r.paise,0))}
 <div>{rows.length-pending} classified · {pending-unknown} to verify · {unknown} awaiting category</div>
 {peak && <div>Highest withdrawals · {peak[0]} · {money(peak[1])}</div>}
 <details><summary>Category totals before review</summary>{ranked(cats).map(([c,v])=><div key={c}>{c} · {money(v)}</div>)}</details>
 </div>
}
