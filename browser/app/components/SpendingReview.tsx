import {useMemo,useState} from "react";
import {formatINR as money,type InsightsData,type Row,type AccountInfo} from "./types";
import {categoryChanges,comparisonWindows} from "../monthReview";
import {summarizeLedger} from "../finance";

export function SpendingReview({data,month,months,jump,types,save,options,rows,accounts,scope,monthScope,today,tamil}:{
 rows:Row[];accounts:AccountInfo[];scope:string;monthScope:boolean;today:string;tamil:boolean;
 data:InsightsData;month:string;months:string[];jump:(m:string)=>void;types:Record<string,string>;
 save:(name:string,kind:string)=>Promise<void>;options:string[]
}){
 const [name,setName]=useState(""),[kind,setKind]=useState("Essential"),[busy,wait]=useState(false);
 const [expanded,expand]=useState(false);
 const tx=(en:string,ta:string)=>tamil?ta:en;
 const report=useMemo(()=>{
   if(!expanded||!monthScope)return null;
   const range=comparisonWindows(month,today);
   if(!range)return null;
   const previous=summarizeLedger(rows,accounts,scope,range.priorFrom,range.priorTo);
   if(!previous.summary.eligibleDebitsPaise)return null;
   const current=summarizeLedger(rows,accounts,scope,range.from,range.to);
   if(!current.summary.eligibleDebitsPaise)return null;
   return {range,prior:previous.summary.netSpendPaise,now:current.summary.netSpendPaise,
     changes:categoryChanges(current.categories,previous.categories)};
 },[expanded,monthScope,month,today,rows,accounts,scope]);
 const fmt=(ym:string)=>new Date(ym+"-01T00:00:00Z").toLocaleDateString("en-IN",{month:"short",year:"numeric",timeZone:"UTC"});
 return <section className="bento-card pulse">
 <header><strong>Monthly review</strong>
 <select aria-label="Review month" value={month} onChange={e=>jump(e.target.value)}>{[...new Set([month,...months])].sort().reverse().map(m=><option key={m} value={m}>{fmt(m)}</option>)}</select>
 <details><summary>Custom categories</summary>
 <form onSubmit={async e=>{e.preventDefault();wait(true);try{await save(name,kind);setName("")}finally{wait(false)}}}>
 <label>New or existing category<input required list="category-options" maxLength={40} value={name} placeholder="Pet care" onChange={e=>{setName(e.target.value);setKind(types[e.target.value]||"Essential")}}/></label>
 <label>Spending type<select value={kind} onChange={e=>setKind(e.target.value)}>{["Essential","Fixed","Flexible"].map(k=><option key={k}>{k}</option>)}</select></label>
 <button disabled={busy||!name.trim()}>Save category</button></form>
 <small>Only flexible spending qualifies for suggested cuts. Fixed and essential costs stay out of estimates. Applies to all accounts.</small>
 <div>{Object.entries(types).map(([k,v])=><button type="button" className="btn-ghost" key={k} onClick={()=>{setName(k);setKind(v)}}>{k} · {v}</button>)}</div>
 </details></header>
 <datalist id="category-options">{options.map(c=><option key={c} value={c}/>)}</datalist>
 <div className="pulseGrid">
 <div><strong>Net spending</strong><h3>{money(data.summary.netSpendPaise)}</h3>
 <small>{tx("Purchases less matched refunds","பொருந்திய பணத்திருப்பங்களைக் கழித்த பின்")}</small></div>
 {(["recurring","alerts"] as const).map(key=>{
 const items=data[key]||[],rec=key==="recurring";
 return <div key={key}><strong>{rec?"Possible recurring payments":"Unusual payments"} · {items.length}</strong>
 <small>{rec?"Similar amount and date for at least 3 consecutive months.":"At least 3× the prior median and ₹500 higher. Check before acting."}</small>
 {items.length?<details><summary>Review {money(items.reduce((v,r)=>v+r.amount,0))}</summary>
 {items.map((r,i)=><p key={i}>{r.label} · {money(r.amount)}<small>{r.date} · {rec?r.count+" months":r.count+" earlier payments"} · prior median {money(r.baseline)}</small></p>)}</details>:<small>No matches in available history.</small>}</div>})}
 </div>
 {monthScope?<details open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
   <summary>{tx("What changed since last month?","கடந்த மாதத்திலிருந்து என்ன மாறியது?")}</summary>
   {expanded&&(report?<>
     <small>{fmt(report.range.priorFrom.slice(0,7))} → {fmt(month)} · {report.range.sharedDays?
       tx("Days 1–","நாட்கள் 1–")+report.range.sharedDays:tx("Full months","முழு மாதங்கள்")}</small>
     <strong>{money(report.prior)} → {money(report.now)} · {report.now===report.prior?
       tx("No net change","மொத்த மாற்றம் இல்லை"):money(Math.abs(report.now-report.prior))+" "+
       (report.now>report.prior?tx("more","அதிகம்"):tx("less","குறைவு"))}
       {report.prior>0&&report.now!==report.prior&&" ("+(100*Math.abs(report.now-report.prior)/report.prior).toFixed(1)+"%)"}</strong>
     <div style={{maxHeight:280,overflow:"auto",fontVariantNumeric:"tabular-nums"}}>
       {report.changes.map(c=><div key={c.name} style={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",columnGap:12,paddingBlock:8,borderBottom:"1px solid var(--border)",overflowWrap:"anywhere"}}>
         <div>{c.name}<small>{money(c.before)} → {money(c.after)}</small></div>
         <strong>{c.difference>0?"+":"−"}{money(Math.abs(c.difference))}</strong>
       </div>)}
       {!report.changes.length&&<small>{tx("All category totals stayed the same.","வகை வாரியான தொகைகள் மாறவில்லை.")}</small>}
     </div>
   </>:<small>{tx("Both months need spending in the comparison period.","ஒப்பிட இரு மாதங்களிலும் அந்த நாட்களில் செலவுகள் தேவை.")}</small>)}
 </details>:<small>{tx("Select a calendar month to compare spending.","செலவை ஒப்பிட ஒரு மாதத்தைத் தேர்வு செய்யவும்.")}</small>}
 <small>Based on imported payments only. Incomplete months can distort comparisons.</small>
 </section>
}
