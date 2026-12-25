import {useState,useEffect,useRef} from "react";
import {Mic,Volume2,Target} from "lucide-react";
import {formatINR as money,type Row,type InsightsData} from "./types";
type Goal={name:string;target:number;saved:number};
type Goals={goals?:Record<string,Goal>};
type Requester=<T>(path:string,body?:BodyInit)=>Promise<T>;
function plan(data:InsightsData,_rows:Row[],pct:number){return (data.opportunities||[]).slice(0,3).map(c=>({...c,cut:Math.floor(c.paise*pct/100)}))}
export function SavingsCoach({api,data,scope,account,rows,month,recording,record}:{
 api:Requester;data:InsightsData;scope:string;account:string;rows:Row[];month:string;recording:boolean;record:(fn:(s:string)=>void)=>void
}){
 const [goal,setGoal]=useState<Goal>(),[edit,editing]=useState(false),[pct,rate]=useState(10);
 const [ta,tamil]=useState(false),[question,ask]=useState(""),[answer,reply]=useState(""),[busy,wait]=useState(false),[error,fail]=useState("");
 const audio=useRef<HTMLAudioElement|null>(null);
 useEffect(()=>{let active=true;api<Goals>("goals").then(b=>{if(active)setGoal(b.goals?.[scope])}).catch(()=>fail("Could not load your goal."));return()=>{active=false;audio.current?.pause()}},[scope]);
 async function run(fn:()=>Promise<void>){fail("");wait(true);try{await fn()}catch(e){fail(e instanceof Error?e.message:"Please try again")}finally{wait(false)}}
 const choices=plan(data,rows,pct), potential=choices.reduce((n,c)=>n+c.cut,0);
 const left=goal?Math.max(0,goal.target-goal.saved):0;
 const lang=(en:string,t:string)=>ta?t:en;
 async function respond(intent:string,period="selected",category=""){
 let d=data,p=choices,label="";
 if(period==="previous"){
 const [y,m]=month.split("-").map(Number);
 const first=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,10),last=new Date(Date.UTC(y,m-1,0)).toISOString().slice(0,10);
 d=(await api<{insights:InsightsData}>("insights?"+new URLSearchParams({accountId:scope,from:first,to:last}))).insights;
 p=plan(d,rows.filter(r=>r.date>=first&&r.date<=last),pct);label=first.slice(0,7)+" · ";
 }
 const cats=d.topCategories||[],top=cats.find(c=>c.category!=="Other");
 let text=lang("Ask about spending, categories, your goal or ways to save.","செலவு, சேமிப்பு அல்லது இலக்கு பற்றி கேளுங்கள்.");
 if(intent==="goal"){reply(goal?lang("You have recorded "+money(goal.saved)+" in savings. Remaining: "+money(left)+".","சேமித்த தொகை "+money(goal.saved)+". இன்னும் "+money(left)+" தேவை."):lang("Set a goal first.","முதலில் இலக்கை அமைக்கவும்."));return}
 if(!d.totalEligibleCount){reply(label+lang("No eligible payments for this period.","இந்த காலத்தில் செலவுகள் இல்லை."));return}
 if(intent==="total")text=lang("Net spending was ","நிகர செலவு ")+money(d.summary.netSpendPaise)+".";
 if(intent==="largest")text=top?lang("Largest labeled category: ","அதிக செலவு செய்த வகை ")+top.category+" · "+money(top.paise):lang("Review merchants first.","முதலில் கடைகளின் வகைகளைத் தேர்வு செய்யவும்.");
 if(intent==="category"){
 const matches=cats.filter(c=>c.category===category||(category==="Food"&&c.category==="Dining"));
 text=matches.length?matches.map(c=>c.category+" · "+money(c.paise)).join(", "):lang("No matching categorized payments.","இந்த வகையில் பதிவுகள் இல்லை.");
 }
 if(intent==="saving")text=p.length?lang("A "+pct+"% cut could free up ","செலவை "+pct+"% குறைத்தால் சேமிக்கக்கூடிய தொகை ")+money(p.reduce((n,c)=>n+c.cut,0))+". "+p.map(c=>c.category+" "+money(c.cut)).join(", "):lang("No repeated flexible spending qualifies yet. Review unresolved payments.","கடைகளின் வகைகளை உறுதி செய்யவும்.");
 if(intent==="recurring"||intent==="alerts"){const items=(intent==="recurring"?d.recurring:d.alerts)||[];text=lang(intent==="recurring"?"Possible recurring payments: ":"Unusual payments: ",intent==="recurring"?"தொடர் செலவுகள்: ":"வழக்கத்திற்கு மாறான செலவுகள்: ")+items.length+" · "+money(items.reduce((n,r)=>n+r.amount,0))}
 if(intent==="trend"){const t=d.previousComparison;text=t.hasPrevious?lang("Previous period: ","முந்தைய காலம் ")+money(t.previousNetPaise||0)+lang(". Change: ",". மாற்றம் ")+money(d.summary.netSpendPaise-(t.previousNetPaise||0)):lang("No previous period to compare.","ஒப்பிட முந்தைய பதிவுகள் இல்லை.")}
 reply(label+text+(d.uncategorizedCount?" · "+d.uncategorizedCount+lang(" payments need review."," பதிவுகள் சரிபார்க்கப்பட வேண்டும்."):""));
 }
 return <section className="bento-card savingsCoach">
 <div className="goalBox">
 <div className="coachHead"><strong><Target size={17}/> Savings goal</strong><small>{account}</small></div>
 {goal&&!edit?<><h3>{goal.name}</h3><div><strong>{money(goal.saved)}</strong> of {money(goal.target)}</div>
 <progress max={goal.target} value={Math.min(goal.saved,goal.target)}/><p>{left?money(left)+" remaining":"Goal reached"} · Manually recorded</p>
 <button className="btn-ghost" onClick={()=>editing(true)}>Update progress</button></>:<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{
 const g={name:String(f.get("name")),target:Math.round(Number(f.get("target"))*100),saved:Math.round(Number(f.get("saved"))*100)};
 const b=await api<Goals>("goals",JSON.stringify({scope,goal:g}));setGoal(b.goals?.[scope]);editing(false);reply("")})}}>
 <label>Goal name<input required name="name" maxLength={60} defaultValue={goal?.name} placeholder="Emergency fund"/></label>
 <div className="coachHead">{[["target","Target (₹)"],["saved","Saved so far (₹)"]].map(([k,l])=><label key={k}>{l}<input required type="number" step=".01" min={k==="target"?".01":"0"} name={k} defaultValue={goal?goal[k as "target"|"saved"]/100:k==="saved"?0:undefined}/></label>)}</div>
 <button disabled={busy}>Save goal</button> {goal&&<button type="button" className="btn-ghost" onClick={()=>editing(false)}>Cancel</button>}</form>}
 </div>
 <div><div className="coachHead"><strong>Savings opportunities</strong><select aria-label="Reduction" value={pct} onChange={e=>{rate(Number(e.target.value));reply("")}}>{[5,10,15,20].map(v=><option key={v} value={v}>{v}% less</option>)}</select></div>
 {choices.length?<><h3>{money(potential)} potential savings</h3>
 {choices.map(c=><div className="coachHead" key={c.category}><span>{c.category} · {money(c.paise)}</span><strong>{money(c.cut)}</strong></div>)}
 <p>Estimate from repeated flexible purchases. Large outliers are excluded. {goal&&left>0?"This would cover "+Math.min(100,Math.floor(potential*100/left))+"% of your remaining goal.":""}</p></>:<p>No repeated flexible spending qualifies yet. One-off purchases are excluded.</p>}
 {data.uncategorizedCount>0&&<p>{data.uncategorizedCount} payments need review. Categories with pending corrections are excluded from this estimate.</p>}
 </div>
 <div><div className="coachHead"><strong>Ask Undiyal</strong><select aria-label="Answer language" value={ta?"ta":"en"} onChange={e=>{audio.current?.pause();tamil(e.target.value==="ta");reply("")}}><option value="en">English</option><option value="ta">தமிழ்</option></select></div>
 <div className="coachQuick">{[["largest","Top spend","அதிக செலவு"],["saving","How to save","சேமிப்பு"],["trend","Compare","ஒப்பிடு"]].map(([key,en,t])=><button disabled={busy} className="btn-ghost" key={key} onClick={()=>void respond(key)}>{lang(en,t)}</button>)}</div>
 <form onSubmit={e=>{e.preventDefault();void run(async()=>{const out=await api<{transcript:string}>("coach",JSON.stringify({text:question,consent:true}));const a=JSON.parse(out.transcript);await respond(a.intent,a.period,a.category)})}}>
 <input aria-label="Question" required maxLength={280} value={question} placeholder={lang("How much did I spend on food?","உணவுக்கு எவ்வளவு செலவு செய்தேன்?")} onChange={e=>ask(e.target.value)}/>
 <div className="coachQuick"><button disabled={busy} type="button" onClick={()=>record(s=>{ask(s);tamil(/[\u0B80-\u0BFF]/.test(s));reply("")})}><Mic size={15}/>{recording?"Stop":"Speak"}</button><button disabled={busy||recording}>{busy?"…":lang("Ask Sarvam","கேளுங்கள்")}</button></div></form>
 {answer&&<div className="coachAnswer" role="status">{answer}<button disabled={busy} className="btn-ghost" onClick={()=>void run(async()=>{audio.current?.pause();const r=await api<{transcript:string}>("coach/speak",JSON.stringify({text:answer,lang:ta?"ta":"en",consent:true}));audio.current=new Audio("data:audio/wav;base64,"+r.transcript);await audio.current.play()})}><Volume2 size={16}/>{lang("Listen","கேளுங்கள்")}</button></div>}
 <small>Speak sends audio, Ask sends your question, and Listen sends the displayed answer including amounts to Sarvam. Quick answers stay local.</small>
 </div>
 {error&&<p role="alert">{error}</p>}
 </section>
}