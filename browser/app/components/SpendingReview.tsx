import {useState} from "react";
import {formatINR as money,type InsightsData} from "./types";

export function SpendingReview({data,month,months,jump,types,save,options}:{
 data:InsightsData;month:string;months:string[];jump:(m:string)=>void;types:Record<string,string>;
 save:(name:string,kind:string)=>Promise<void>;options:string[]
}){
 const [name,setName]=useState(""),[kind,setKind]=useState("Essential"),[busy,wait]=useState(false);
 const previous=data.previousComparison,change=data.summary.netSpendPaise-(previous.previousNetPaise||0);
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
 {previous.hasPrevious&&data.totalEligibleCount>0?<><span>{money(Math.abs(change))} {change>0?"more":change<0?"less":"change"} ({Math.abs(previous.changePercent||0)}%)</span>
 <small>Previous month · {money(previous.previousNetPaise||0)}</small></>:<small>Both months need recorded spending to compare.</small>}</div>
 {(["recurring","alerts"] as const).map(key=>{
 const items=data[key]||[],rec=key==="recurring";
 return <div key={key}><strong>{rec?"Possible recurring payments":"Unusual payments"} · {items.length}</strong>
 <small>{rec?"Similar amount and date for at least 3 consecutive months.":"At least 3× the prior median and ₹500 higher. Check before acting."}</small>
 {items.length?<details><summary>Review {money(items.reduce((v,r)=>v+r.amount,0))}</summary>
 {items.map((r,i)=><p key={i}>{r.label} · {money(r.amount)}<small>{r.date} · {rec?r.count+" months":r.count+" earlier payments"} · prior median {money(r.baseline)}</small></p>)}</details>:<small>No matches in available history.</small>}</div>})}
 </div><small>Based on imported payments only. Incomplete months can distort comparisons.</small>
 </section>
}