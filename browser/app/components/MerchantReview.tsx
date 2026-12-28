import {PrismPick} from "./MoneyLab"
import {localHint,checkPayee} from "../localHint";
import {useId,useState} from "react";
import {Mic,Square,ChevronDown} from "lucide-react";
import {formatINR,type Row} from "./types";
import {type TalkLang} from "../i18n";
import {categoryKeys,localized,spokenLabel} from "../categoryLabels";
import {groupMerchantReview,includedRows,rowSelectionKey} from "../merchantIntelligence";

type Selection={items:Row[];category:string};
type Props={example?:boolean;learned:(row:Row)=>string;persistent:boolean;
 rows:Row[];saved:boolean;apply:(changes:Selection[],done:()=>void)=>void;
 speak:(accept:(c:string)=>void)=>void;recording:boolean;busy:boolean;title:(r:Row)=>string;
 categories:string[];accountName:(r:Row)=>string;language:TalkLang;
 suggestions:Map<string,string>;create:(name:string,kind:string)=>Promise<string>;
};
const NO_EXCLUSIONS:Set<string>=new Set();
export function MerchantReview({learned,persistent,example,rows,saved,apply,speak,recording,busy,title,categories,accountName,language,suggestions,create}:Props){
 const t=(k:string)=>localized(language,k);
 const [query,search]=useState("");
 const [active,listen]=useState("");
 const [values,set]=useState<Record<string,string>>({});
 const [excluded,setExcluded]=useState<Record<string,Set<string>>>({});
 const [skipped,setSkipped]=useState<Set<string>>(()=>new Set());
 const [showSkipped,setShowSkipped]=useState(false);
 const [adding,add]=useState("");
 const [newName,rename]=useState("");
 const [kind,assign]=useState("Flexible");
 const [error,report]=useState("");
 const [creating,pending]=useState(false);
 const listId=useId();
 const groups=groupMerchantReview(rows,{title,accountName,suggestions});
 if(!groups.length)return null;
 const activeGroups=groups.filter(g=>!skipped.has(g.key));
 const skippedCount=groups.length-activeGroups.length;
 const total=activeGroups.reduce((n,g)=>n+g.count,0);
 const prior=new Map(groups.map(g=>[g.key,learned(g.rows[0])]));
 const localHints=new Map(groups.map(g=>[g.key,prior.get(g.key)||localHint(g.title,g.rows)]));
 const suggested=activeGroups.filter(g=>suggestions.get(g.key)||localHints.get(g.key));
 const covered=suggested.reduce((n,g)=>n+g.count,0);
 const questions=new Map(activeGroups.filter(g=>!localHints.get(g.key)&&!suggestions.get(g.key)).map(g=>[g.key,checkPayee(g.title,g.rows)]));
 const tentative=activeGroups.reduce((sum,g)=>sum+(questions.get(g.key)?g.count:0),0);
 const change=(key:string,v:string)=>set(old=>({...old,[key]:v}));
 const toggleRow=(key:string,rk:string)=>setExcluded(old=>{
  const next=new Set(old[key]||[]);
  if(next.has(rk))next.delete(rk);else next.add(rk);
  return {...old,[key]:next};
 });
 const skipGroup=(key:string)=>setSkipped(old=>{const next=new Set(old);next.add(key);return next});
 const restoreGroup=(key:string)=>setSkipped(old=>{const next=new Set(old);next.delete(key);return next});
 const selections:Selection[]=[];
 for(const g of activeGroups){
  const category=values[g.key]?.trim();
  if(!category||category.toLowerCase()==="other")continue;
  const items=includedRows(g.rows,excluded[g.key]||NO_EXCLUSIONS);
  if(items.length)selections.push({items,category});
 }
 const selectedPayments=selections.reduce((n,c)=>n+c.items.length,0);
 const options=[...new Set([...categoryKeys,...categories,...Object.values(values)])].filter(c=>c&&!["Other","Refund","Income"].includes(c));
 const needle=query.trim().toLowerCase();
 const matched=groups.filter(g=>{
  const key=g.key;
  return [key,g.title,g.accountName,g.rationale.text,g.aliases.join(" "),g.suggestion||"",suggestions.get(key)||"",t(suggestions.get(key)||"")].join(" ").toLowerCase().includes(needle);
 });
 const visible=matched.filter(g=>showSkipped||!skipped.has(g.key));
 return <details className="merchantHub" open={!saved||example||suggestions.size>0||undefined}>
 <summary><span><strong>{t("Review merchants")} ({activeGroups.length})</strong><small>{total} {t("payments")} · {covered} {t("Suggested")} · {tentative} to verify · {total-covered-tentative} need a choice</small></span><ChevronDown size={18}/></summary>
 <div className="merchantBody">
 <small>Choose once per merchant. Open a name to exclude individual payments. Sarvam keywords run locally. {persistent?"Saved corrections are remembered in this vault.":"Corrections last until reload. Use a Personal Vault for future sessions."}</small>
 {suggested.length>0&&<button className="btn-ghost btn-sm" type="button" onClick={()=>set(old=>{
 const next={...old};for(const g of suggested)if(!(g.key in old))next[g.key]=prior.get(g.key)||suggestions.get(g.key)||localHints.get(g.key)||"";return next
 })}>Select suggestions for review</button>}
 <div className="merchantFilters"><input type="search" aria-label={t("Search")} placeholder={t("Search")} value={query} onChange={e=>search(e.target.value)}/>
 {skippedCount>0&&<label className="merchantSkippedToggle"><input type="checkbox" checked={showSkipped} onChange={e=>setShowSkipped(e.target.checked)}/><span>Show skipped ({skippedCount})</span></label>}
 </div>
 <datalist id={listId}>{options.map(c=><option key={c} value={c}>{t(c)}</option>)}</datalist>
 <div className="merchantList">
 {!visible.length&&<p className="merchantEmpty">{skippedCount===groups.length&&!showSkipped&&!query.trim()?"All merchants are skipped for this save. Turn on Show skipped above to restore them.":`${t("Search")} · 0`}</p>}
 {visible.map(group=>{
  const key=group.key,name=group.title,isSkipped=skipped.has(key);
  const ex=excluded[key]||NO_EXCLUSIONS;
  const inc=includedRows(group.rows,ex);
  const live=recording&&active===key;
  const local=[...new Set(group.rows.map(r=>r.category).filter(c=>c!=="Other"))];
  const ai=prior.get(key)?undefined:suggestions.get(key)||group.suggestion;
  const question=questions.get(key);const hint=ai||localHints.get(key)||(local.length===1?local[0]:question?.category||"");
  const edited=values[key];
  const first=group.rows[0];
  const upi=/^upi[/-]/i.test(first.originalNarration||first.item);
  const shortcuts=[...new Set([hint,upi?"Personal transfer":"Shopping","Food","Groceries","Travel"].filter(Boolean))].slice(0,3);
  const pick=(v:string)=>change(key,v);
  const rationale=<div className="merchantRationaleRow"><div>
   <p className="merchantRationale">{group.rationale.text}</p>
   {group.aliases.length>1&&<p className="merchantAliases">Aliases: {group.aliases.slice(0,3).join(", ")}</p>}
  </div>{isSkipped
   ?<button type="button" className="btn-ghost merchantRestore" onClick={()=>restoreGroup(key)}>Restore</button>
   :<button type="button" className="btn-ghost merchantSkip" onClick={()=>skipGroup(key)}>Skip</button>}</div>;
  return <div key={key} className="merchantLine" data-skipped={isSkipped||undefined}>
  <details><summary><strong>{name}</strong><small>{group.accountName} · {group.count} {t("payments")} · {formatINR(group.totalPaise)}</small></summary>
  {group.rows.map((r,i)=>{const rk=rowSelectionKey(r,i);return <label key={`${rk}:${i}`} className="merchantException">
   <input type="checkbox" checked={!ex.has(rk)} disabled={isSkipped} aria-label={`Include payment — ${name} — ${r.date} — ${formatINR(r.paise)}`} onChange={()=>toggleRow(key,rk)}/>
   <span>{r.date} · {formatINR(r.paise)} · {r.originalNarration||r.item}</span>
  </label>})}
  {inc.length<group.rows.length&&<small className="merchantIncluded">Included: {inc.length} of {group.rows.length}{inc.length?" — exceptions apply to this save only":" — none of this merchant will be applied"}</small>}
  </details>
  {isSkipped?<div className="categoryPanel merchantSkippedPanel">
   {rationale}
   <small>Skipped for this save. Restore to review and include {name} again.</small>
  </div>:<div className="categoryPanel">
   <div className="merchantActions"><small>{question?question.reason:prior.get(key)?"Your previous choice · check payee":ai?"Sarvam AI · check match":hint?"Possible match · check category":"Uncertain · choose or speak"}</small>
   <button type="button" className="btn-ghost merchantSkip" onClick={()=>skipGroup(key)}>Skip</button></div>
   {example && saved && group.rows.length===21 && group.rows.every(r=>r.originalNarration?.includes("cornerbasket@demo")) && <div style={{marginBottom:10}}>
   <button type="button" aria-label="Replay Tamil example" onClick={()=>{const audio=new Audio('/undiyal/groceries.wav');void audio.play().catch(()=>{});pick(spokenLabel("மளிகை")||"Groceries")}}>▶ Replay Tamil example</button>
   <small style={{display:"block",marginTop:5}}>Recorded example result · மளிகை → Groceries. Or choose your own category.</small></div>}
   <div className="categoryChips">{shortcuts.map(c=><button type="button" key={c} className="btn-ghost" data-hint={c===hint} aria-pressed={values[key]===c} onClick={()=>pick(values[key]===c?"":c)}>{c===hint?(ai?"AI · ":"")+(question?"Check":t("Suggested"))+" · ":""}{t(c)}</button>)}</div>
   <details><summary>More options</summary><p className="merchantRationale">{group.rationale.text}</p><label className="suggestionEdit"><span className="suggestionEditLabel">Suggestion</span>
   <input type="text" list={listId} autoComplete="off" maxLength={60} placeholder={t("Choose category")} aria-label={`Edit suggestion — ${name}`} value={edited??(question?"":hint)} onChange={e=>pick(e.target.value)}/></label>
   <PrismPick key={key} name={name} categories={options} choose={pick}/></details>
   <div className="merchantPick">
   <select aria-label={t("Choose category")+" · "+name} value={edited||""} onChange={e=>{if(e.target.value==="__add__"){add(key);rename("");report("");return}pick(e.target.value)}}>
   <option value="">{t("Choose category")}</option><option value="__add__">+ {t("Add category")}</option>
   {options.map(c=><option key={c} value={c}>{t(c)}</option>)}</select>
   <button type="button" aria-label={live?t("Stop"):t("Speak category")+" · "+name} disabled={busy||(recording&&!live)} onClick={()=>{listen(key);speak(v=>pick(spokenLabel(v)||v))}}>{live?<Square size={16}/>:<Mic size={17}/>}</button>
   </div>
   {adding===key&&<div className="newCategory">
   <input maxLength={40} placeholder={t("Category name")} aria-label={t("Category name")} value={newName} onChange={e=>rename(e.target.value)}/>
   <select aria-label="Category type" value={kind} onChange={e=>assign(e.target.value)}>{["Flexible","Essential","Fixed"].map(k=><option key={k} value={k}>{t(k)}</option>)}</select>
   <button type="button" disabled={!newName.trim()||creating} onClick={async()=>{pending(true);try{
   const cleanName=newName.trim().replace(/\s+/g," ");
   const existing=spokenLabel(cleanName)||options.find(c=>c.toLowerCase()===cleanName.toLowerCase());
   pick(existing||await create(cleanName,kind));add("");
   }catch(e){report(String(e))}finally{pending(false)}}}>{t("Save")}</button>
   <button type="button" className="btn-ghost" disabled={creating} onClick={()=>add("")}>{t("Cancel")}</button>
   {error&&<small role="alert">{error}</small>}</div>}
  </div>}
  </div>})}
 </div>
 <footer><small>{recording&&active?t("Stop")+"…":t("Review")+" · "+selectedPayments+" "+t("payments")+(selections.length?" · "+selections.length+" merchant"+(selections.length===1?"":"s"):"")}</small>
 <button type="button" disabled={busy||recording||creating||!selections.length} onClick={()=>apply(selections,()=>{set({});setExcluded({});setSkipped(new Set());setShowSkipped(false);search("");listen("");add("");rename("");report("")})}>{t(saved?"Save":"Apply")} ({selections.length})</button>
 </footer></div></details>
}
