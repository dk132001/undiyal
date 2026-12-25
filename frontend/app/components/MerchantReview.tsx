import {useId,useState} from "react";
import {Mic,Square,ChevronDown} from "lucide-react";
import {formatINR,type Row} from "./types";

type Selection={items:Row[];category:string};
export function MerchantReview({rows,saved,apply,speak,recording,busy,title,categories,accountName}:{
 rows:Row[];saved:boolean;apply:(changes:Selection[],done:()=>void)=>void;
 speak:(accept:(c:string)=>void)=>void;recording:boolean;busy:boolean;title:(r:Row)=>string;
 categories:string[];accountName:(r:Row)=>string
}){
 const id=useId();
 const [query,search]=useState("");
 const [active,listen]=useState("");
 const [values,set]=useState<Record<string,string>>({});
 const groups=new Map<string,Row[]>();
 for(const r of rows){
   if(r.direction==="credit"||(!r.needsReview&&r.category.toLowerCase()!=="other")||!r.merchantKey)continue;
   const list=groups.get(r.merchantKey)||[];
   list.push(r);groups.set(r.merchantKey,list);
 }
 const sorted=[...groups].sort((a,b)=>b[1].length-a[1].length||title(a[1][0]).localeCompare(title(b[1][0])));
 const selections=sorted.map(([key,items])=>({items,category:values[key]?.trim()})).filter(x=>x.category&&x.category.toLowerCase()!=="other");
 const visible=sorted.filter(([key,list])=>[key,title(list[0]),accountName(list[0])].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 if(!groups.size)return null;
 return <details className="merchantHub">
 <summary><span><strong>Review merchants</strong><small>{groups.size} merchants · {sorted.reduce((n,[,v])=>n+v.length,0)} payments {saved?"· Saved records":"· This import"}</small></span><ChevronDown size={18}/></summary>
 <div className="merchantBody">
 <p>Choose a category or tap the mic and speak in Tamil or English. Tap again to stop. Sarvam transcribes the audio.</p>
 <input type="search" aria-label="Search merchants" placeholder="Search merchant, UPI ID or account" value={query} onChange={e=>search(e.target.value)}/>
 <datalist id={id}>{[...new Set([...categories,"Vehicle & parts","Education","Personal Care","Subscriptions","Insurance","Cash","Rent"])].filter(c=>!["Other","Refund","Income"].includes(c)).sort().map(c=><option key={c} value={c}/>)}</datalist>
 <div className="merchantList">
 {!visible.length&&<p>No matching merchants. Clear the search to see everyone.</p>}
 {visible.map(([key,list])=>{
 const change=(v:string)=>set(old=>({...old,[key]:v}));
 const name=title(list[0]),live=recording&&active===key;
 return <div key={key} className="merchantLine">
 <details><summary><strong>{name}</strong><small>{accountName(list[0])} · {list.length} {list.length===1?"payment":"payments"} · {formatINR(list.reduce((n,r)=>n+r.paise,0))}</small></summary>
 {list.map((r,i)=><p key={i}>{r.date} · {formatINR(r.paise)} · {r.originalNarration||r.item}</p>)}</details>
 <div className="merchantPick">
 <input list={id} aria-label={"Category for "+name} placeholder={list[0].category==="Other"?"Choose category":"Suggested: "+list[0].category} value={values[key]||""} onChange={e=>change(e.target.value)}/>
 <button type="button" aria-label={live?"Stop recording":"Speak category for "+name} disabled={busy||(recording&&!live)} onClick={()=>{listen(key);speak(change)}}>{live?<Square size={16}/>:<Mic size={17}/>}</button>
 </div></div>})}
 </div>
 <footer><small>{recording&&active?"Listening…":saved?"All dates · Corrections are remembered per account.":"Save the statement to remember these corrections."}</small>
 <button type="button" disabled={busy||recording||!selections.length} onClick={()=>apply(selections,()=>{set({});search("")})}>{saved?"Save selections":"Apply selections"} ({selections.length})</button>
 </footer></div></details>
}