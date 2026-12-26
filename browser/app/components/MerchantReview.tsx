import {PrismPick} from "./MoneyLab"
import {useState} from "react";
import {Mic,Square,ChevronDown} from "lucide-react";
import {formatINR,type Row} from "./types";
import {TALK_LANG_LABELS,type TalkLang} from "../i18n";
import {categoryKeys,localized,spokenLabel} from "../categoryLabels";

type Selection={items:Row[];category:string};
type Props={example?:boolean;
 rows:Row[];saved:boolean;apply:(changes:Selection[],done:()=>void)=>void;
 speak:(accept:(c:string)=>void)=>void;recording:boolean;busy:boolean;title:(r:Row)=>string;
 categories:string[];accountName:(r:Row)=>string;language:TalkLang;
 suggestions:Map<string,string>;create:(name:string,kind:string)=>Promise<string>;
};
export function MerchantReview({example,rows,saved,apply,speak,recording,busy,title,categories,accountName,language,suggestions,create}:Props){
 const [lang,choose]=useState(language);
 const t=(k:string)=>localized(lang,k);
 const [query,search]=useState("");
 const [active,listen]=useState("");
 const [values,set]=useState<Record<string,string>>({});
 const [adding,add]=useState("");
 const [newName,rename]=useState("");
 const [kind,assign]=useState("Flexible");
 const [error,report]=useState("");
 const [creating,pending]=useState(false);
 const groups=new Map<string,Row[]>();
 for(const r of rows){
   if(r.direction==="credit"||(!r.needsReview&&r.category.toLowerCase()!=="other")||!r.merchantKey)continue;
   const list=groups.get(r.merchantKey)||[];
   list.push(r);groups.set(r.merchantKey,list);
 }
 if(!groups.size)return null;
 const sorted=[...groups].sort(([a,x],[b,y])=>Number(suggestions.has(b))-Number(suggestions.has(a))||y.length-x.length||title(x[0]).localeCompare(title(y[0])));
 const selections=sorted.map(([key,items])=>({items,category:values[key]?.trim()})).filter(x=>x.category&&x.category.toLowerCase()!=="other");
 const options=[...new Set([...categoryKeys,...categories,...Object.values(values)])].filter(c=>c&&!["Other","Refund","Income"].includes(c));
 const visible=sorted.filter(([key,list])=>[key,title(list[0]),accountName(list[0]),t(suggestions.get(key)||"")].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const total=sorted.reduce((n,[,v])=>n+v.length,0);
 return <details className="merchantHub" open={example||suggestions.size>0||undefined}>
 <summary><span><strong>{t("Review merchants")} ({groups.size})</strong><small>{total} {t("payments")}{suggestions.size>0?" · Sarvam AI "+sorted.filter(([k])=>suggestions.has(k)).length:""}</small></span><ChevronDown size={18}/></summary>
 <div className="merchantBody">
 <div className="merchantFilters"><input type="search" aria-label={t("Search")} placeholder={t("Search")} value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Category language" value={lang} onChange={e=>choose(e.target.value as TalkLang)}>{Object.entries(TALK_LANG_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
 <div className="merchantList">
 {!visible.length&&<p>{t("Search")} · 0</p>}
 {visible.map(([key,list])=>{
 const change=(v:string)=>set(old=>({...old,[key]:v}));
 const name=title(list[0]),live=recording&&active===key;
 const local=[...new Set(list.map(r=>r.category).filter(c=>c!=="Other"))];
 const ai=suggestions.get(key);
 const hint=ai||(local.length===1?local[0]:"");
 const upi=/^upi[/-]/i.test(list[0].originalNarration||list[0].item);
 const shortcuts=[...new Set([hint,upi?"Personal transfer":"Shopping","Food","Groceries","Travel"].filter(Boolean))].slice(0,3);
 return <div key={key} className="merchantLine">
 <details><summary><strong>{name}</strong><small>{accountName(list[0])} · {list.length} {t("payments")} · {formatINR(list.reduce((n,r)=>n+r.paise,0))}</small></summary>
 {list.map((r,i)=><p key={i}>{r.date} · {formatINR(r.paise)} · {r.originalNarration||r.item}</p>)}</details>
 <div className="categoryPanel">{example && saved && list.length===21 && list.every(r=>r.originalNarration?.includes("cornerbasket@demo")) && <div style={{marginBottom:10}}>
 <button type="button" aria-label="Replay Tamil example" onClick={()=>{const audio=new Audio('/undiyal/groceries.wav');void audio.play().catch(()=>{});change(spokenLabel("மளிகை")||"Groceries")}}>▶ Replay Tamil example</button>
 <small style={{display:"block",marginTop:5}}>Recorded Saaras result · மளிகை → Groceries. Or choose your own category.</small></div>}
 <div className="categoryChips">{shortcuts.map(c=><button type="button" key={c} className="btn-ghost" data-hint={c===hint} aria-pressed={values[key]===c} onClick={()=>change(values[key]===c?"":c)}>{c===hint?(ai?"Sarvam · ":"")+t("Suggested")+" · ":""}{t(c)}</button>)}</div>
 <PrismPick key={key} name={name} categories={options} choose={change}/>
 <div className="merchantPick">
 <select aria-label={t("Choose category")+" · "+name} value={values[key]||""} onChange={e=>{if(e.target.value==="__add__"){add(key);rename("");report("");return}change(e.target.value)}}>
 <option value="">{t("Choose category")}</option><option value="__add__">+ {t("Add category")}</option>
 {options.map(c=><option key={c} value={c}>{t(c)}</option>)}</select>
 <button type="button" aria-label={live?t("Stop"):t("Speak category")+" · "+name} disabled={busy||(recording&&!live)} onClick={()=>{listen(key);speak(v=>change(spokenLabel(v)||v))}}>{live?<Square size={16}/>:<Mic size={17}/>}</button>
 </div>
 {adding===key&&<div className="newCategory">
 <input maxLength={40} placeholder={t("Category name")} aria-label={t("Category name")} value={newName} onChange={e=>rename(e.target.value)}/>
 <select aria-label="Category type" value={kind} onChange={e=>assign(e.target.value)}>{["Flexible","Essential","Fixed"].map(k=><option key={k} value={k}>{t(k)}</option>)}</select>
 <button type="button" disabled={!newName.trim()||creating} onClick={async()=>{pending(true);try{
 const name=newName.trim().replace(/\s+/g," ");
 const existing=spokenLabel(name)||options.find(c=>c.toLowerCase()===name.toLowerCase());
 change(existing||await create(name,kind));add("");
 }catch(e){report(String(e))}finally{pending(false)}}}>{t("Save")}</button>
 <button type="button" className="btn-ghost" disabled={creating} onClick={()=>add("")}>{t("Cancel")}</button>
 {error&&<small role="alert">{error}</small>}</div>}
 </div></div>})}
 </div>
 <footer><small>{recording&&active?t("Stop")+"…":t("Review")+" · "+selections.reduce((n,c)=>n+c.items.length,0)+" "+t("payments")}</small>
 <button type="button" disabled={busy||recording||creating||!selections.length} onClick={()=>apply(selections,()=>{set({});search("")})}>{t(saved?"Save":"Apply")} ({selections.length})</button>
 </footer></div></details>
}
