import {useEffect,useRef,useState} from "react";
import {Mic,Square} from "lucide-react";
import {localized,spokenLabel} from "../categoryLabels";
import type {MerchantReviewGroup} from "../merchantIntelligence";
import {formatINR} from "./types";
import styles from "./RapidReview.module.css";

type Lang="en"|"ta";
type Props={
 groups:MerchantReviewGroup[];
 options:string[];
 initial:Lang;
 busy:boolean;
 recording:boolean;
 speak:(accept:(value:string)=>void,lang:Lang,onError:(message:string)=>void)=>void;
 name:(g:MerchantReviewGroup)=>string;
 hint:(g:MerchantReviewGroup)=>string;
 choose:(key:string,category:string)=>void;
 exit:()=>void;
};
export function RapidReview({groups,options,initial,busy,recording,speak,name,hint,choose,exit}:Props){
 const [lang,setLang]=useState(initial);
 const [step,setStep]=useState(0);
 const [message,setMessage]=useState("");
 const [last,setLast]=useState("");
 const [listening,setListening]=useState(false);
 const version=useRef(0);
 useEffect(()=>()=>{version.current++},[]);
 const tr=(en:string,ta:string)=>lang==="ta"?ta:en;
 const group=groups[step];
 const blocked=busy||recording;
 const category=(s:string)=>localized(lang,s);
 function advance(value:string){
   version.current++;
   if(value)choose(group.key,value);
   setLast(name(group)+" · "+(value?category(value):tr("Skipped","தவிர்க்கப்பட்டது")));
   setMessage("");setStep(step+1);
 }
 function voice(){
   if(recording){speak(()=>{},lang,()=>{});return}
   const token=++version.current;
   setListening(true);setMessage("");
   speak(value=>{
     if(token!==version.current)return;
     setListening(false);
     const normalized=value.trim().replace(/[।.!?]+$/u,"").trim().toLowerCase();
     const match=spokenLabel(normalized)||options.find(c=>c.toLowerCase()===normalized);
     if(!match||!options.includes(match)){
       setMessage(tr("Category unclear. Try again or choose below.","வகை தெளிவில்லை. மீண்டும் சொல்லுங்கள் அல்லது கீழே தேர்வு செய்யுங்கள்."));return;
     }
     advance(match);
   },lang,error=>{if(token===version.current){setListening(false);setMessage(error)}});
 }
 const suggested=group&&hint(group);
 return <section className={styles.panel} aria-label="Rapid voice review">
   <div className={styles.bar}>
     <b>{tr("Rapid voice review","விரைவு குரல் பதிவு")} · {step} / {groups.length}</b>
     <select aria-label="Rapid review language" disabled={blocked} value={lang} onChange={e=>{setLang(e.target.value as Lang);setMessage("")}}>
       <option value="en">English</option><option value="ta">தமிழ்</option>
     </select>
   </div>
   <progress value={step} max={groups.length}/>
   <div aria-live="polite">
     {last&&<small>{last}</small>}
     {group?<><h3>{name(group)}</h3>
       <p>{group.count} {tr("payments","பரிவர்த்தனைகள்")} · {formatINR(group.totalPaise)} · {group.accountName}</p>
       {group.key.includes("|address:")&&<small>{tr("Partial UPI ID. Check the payments first.","முழுமையற்ற UPI முகவரி. பதிவுகளைச் சரிபார்க்கவும்.")}</small>}
     </>:<p>{tr("End of queue. Check your choices before saving.","வரிசை முடிந்தது. சேமிக்கும் முன் சரிபார்க்கவும்.")}</p>}
   </div>
   {group&&<>
     <details key={group.key}><summary>{tr("Check payments","பதிவுகளைப் பார்க்க")}</summary>
       <div className={styles.entries}>{group.rows.map((row,i)=><div key={i}>{row.date} · {formatINR(row.paise)}</div>)}</div>
       <small>{tr("For mixed purchases, skip and split in the merchant list.","வேறு வகைச் செலவுகள் இருந்தால் தவிர்த்து பட்டியலில் பிரிக்கவும்.")}</small>
     </details>
     <button type="button" className={styles.mic} aria-pressed={recording&&listening} disabled={recording?!listening:busy} onClick={voice}>
       {recording&&listening?<><Square size={17}/>{tr("Stop and categorize","நிறுத்தி வகைப்படுத்து")}</>:<><Mic size={17}/>{busy&&listening?tr("Listening…","செயலாக்கம்…"):tr("Speak category","வகையைச் சொல்லுங்கள்")}</>}
     </button>
     <small>{tr("Say “Groceries”, then tap Stop. Only your audio goes to Sarvam. Matches advance automatically.","“இது மளிகை சாமான்கள்” என்று சொல்லி நிறுத்தவும். குரல் மட்டும் Sarvam க்கு அனுப்பப்படும். வகை கிடைத்தால் அடுத்த பதிவு வரும்.")}</small>
     {message&&<p role="alert">{message}</p>}
     <div className={styles.bar}>
       {suggested&&options.includes(suggested)&&<button className="btn-ghost" type="button" disabled={blocked} onClick={()=>advance(suggested)}>{tr("Use","தேர்வு")} · {category(suggested)}</button>}
       <select disabled={blocked} aria-label="Rapid review category" value="" onChange={e=>{if(e.target.value)advance(e.target.value)}}>
         <option value="">{tr("Choose instead","வகையைத் தேர்வு செய்")}</option>
         {options.map(c=><option value={c} key={c}>{category(c)}</option>)}
       </select>
     </div>
   </>}
   <div className={styles.bar}>
     <button className="btn-ghost" type="button" disabled={blocked||!step} onClick={()=>{
       version.current++;choose(groups[step-1].key,"");setLast("");setMessage("");setStep(step-1);
     }}>{tr("Undo last","பின்செல்")}</button>
     {group&&<button className="btn-ghost" type="button" disabled={blocked} onClick={()=>advance("")}>{tr("Skip","தவிர்")}</button>}
     <button className="btn-ghost" type="button" disabled={blocked} onClick={exit}>{tr("Review choices","தேர்வுகளைப் பார்க்க")}</button>
   </div>
 </section>
}
