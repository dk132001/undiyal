import {useMemo,useState} from "react";
import {summarizeLedger,type LedgerTotals} from "../finance";
import type {ExpenseRow} from "../input";
import {savingsReview} from "../savingsReview";
import {formatINR as money,type InsightsData} from "./types";
import styles from "./SavingsReview.module.css";

export function SavingsReview({rows,scope,purchases,data,kinds,today,period,review,tamil}:{
  rows:ExpenseRow[];scope:string; purchases:NonNullable<LedgerTotals["netPurchases"]>; data:InsightsData;
  kinds:Record<string,string>; today:string; period:string; review?:()=>void;tamil:boolean;
}){
  const tr=(en:string,ta:string)=>tamil?ta:en;
  const [history,showHistory]=useState(false);
  const ideas=useMemo(()=>history ? savingsReview(summarizeLedger(rows,[],scope,"",today).netPurchases??[],null,kinds,today) : savingsReview(purchases,data.opportunities||[],kinds,today),[history,rows,scope,purchases,data,kinds,today]);
  const [omit,setOmit]=useState<string[]>([]);
  const [challenge,setChallenge]=useState("");
  const chosen=ideas.filter(i=>!omit.includes(i.category));
  const total=chosen.reduce((s,i)=>s+i.cut,0);
  const active=chosen.find(i=>i.category===challenge);
  return <section className={styles.sheet+" bento-card"} aria-label="Where could I have saved?">
    <small>{history?tr("All imported history · same account selection","அனைத்து பதிவுகளும் · தேர்ந்தெடுத்த கணக்குகள்"):period} · {tr("Recorded purchases only","பதிவான செலவுகள் மட்டும்")}</small>
    <h2>{tr("Where could I have saved?","எங்கே சேமித்திருக்கலாம்?")}</h2>
    <button className="btn-ghost" type="button" aria-pressed={history} onClick={()=>{showHistory(!history);setOmit([]);setChallenge("")}}>{history?tr("Back to selected dates","தேர்ந்தெடுத்த நாட்கள்"):tr("Check all recorded dates","அனைத்து நாட்களையும் பார்க்க")}</button>
    {history&&<p>{tr("Only confirmed payments through today. The total covers the entire history, not a monthly target.","இன்று வரை உறுதியான செலவுகள் மட்டும். இது மாத இலக்கு அல்ல.")}</p>}
    {ideas.length>0 ? <>
      <p><strong data-estimate={total}>{money(total)}</strong> {tr("possible reduction for this period. Untick anything you need.","இந்தக் காலத்தில் குறைத்திருக்கக்கூடிய தொகை. தேவையான செலவுகளை விலக்குங்கள்.")}</p>
      {ideas.map(i=><div className={styles.line} key={i.category} data-cut={i.cut} data-base={i.base} data-typical={i.typical}>
        <label><input type="checkbox" checked={!omit.includes(i.category)} onChange={e=>{
          setOmit(e.target.checked?omit.filter(c=>c!==i.category):[...omit,i.category]);
          if(challenge===i.category)setChallenge("");
        }}/>{i.category}<b>{money(i.cut)}</b></label>
        <small>{i.count} {tr("payments across","முறை ·")} {i.days} {tr("days","நாட்கள்")} · {money(i.base)} · {tr("Typical","வழக்கமானது")} {money(i.typical)}</small>
        <p>{i.cut===i.typical?tr("Skip one optional purchase","ஒரு விருப்பச் செலவைத் தவிர்க்கவும்"):tr("Try one smaller purchase","ஒரு செலவைக் குறைத்துப் பாருங்கள்")} · {money(i.typical)} → {money(i.typical-i.cut)}</p>
        {i.excluded>0&&<small>{tr("Unusually large payments excluded","விலக்கப்பட்ட பெரிய செலவுகள்")} · {i.excluded}</small>}
        {i.weekly>0&&!omit.includes(i.category)&&<button type="button" aria-pressed={challenge===i.category} className="btn-ghost" onClick={()=>setChallenge(challenge===i.category?"":i.category)}>
          {challenge===i.category?tr("Cancel challenge","சவாலை ரத்து செய்"):tr("Try a 7-day challenge","7 நாள் சவால்")} · {money(i.weekly)}
        </button>}
      </div>)}
      {active&&<div role="status" className={styles.challenge}><b>{active.category} · {money(active.weekly)}</b>
        <p>{tr("Over the next 7 days, spend this much less on one purchase if it comes up. Skip it if essential.","அடுத்த 7 நாட்களில் இந்த வகையில் ஒரு செலவு வந்தால் இந்த அளவு குறைக்கவும். அவசியமான செலவைத் தவிர்க்க வேண்டாம்.")}</p>
        <small>{tr("Based on","கணக்கு")} {money(active.cut)} ÷ {Math.ceil(active.span/7)} {tr("weeks of purchases. Session only. No savings booked.","வாரங்கள். இந்த அமர்வுக்கு மட்டும். சேமிப்பாகப் பதிவாகாது.")}</small>
      </div>}
      <details><summary>{tr("How this was calculated","கணக்கிட்ட விதம்")}</summary>
      <p>{tr("Up to three flexible categories with payments on at least two dates. After matched refunds, exclude payments over twice the lower median. Take the smaller of 10% of the remaining spend or one typical payment (lower median), rounded down to rupees. Weekly targets divide that by weeks spanned, rounding partial weeks up.","இரண்டு நாட்களிலாவது செலவிட்ட மூன்று விருப்ப வகைகள் வரை. பணத் திருப்பத்தைக் கழித்து, கீழ் இடைநிலைத் தொகையின் இரு மடங்குக்கு மேலான செலவுகள் நீக்கப்படும். மீதியில் 10% அல்லது ஒரு வழக்கமான செலவு, இதில் குறைவானது முழு ரூபாயில். பகுதி வாரமும் ஒரு வாரமாகும்.")}</p></details>
    </>:<p>{tr("No reliable cut yet. We need flexible purchases on two different days in the same category.","ஒரே விருப்ப வகையில் இரண்டு வெவ்வேறு நாட்களில் செலவுகள் தேவை.")}</p>}
    {review&&data.uncategorizedCount>0&&!history&&<button type="button" className="btn-ghost" onClick={review}>{tr("Review uncategorized payments","வகைப்படுத்தாத செலவுகளைச் சரிபார்க்கவும்")}</button>}
  </section>
}
