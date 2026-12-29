import type { LedgerTotals } from "./finance";

type Purchase = NonNullable<LedgerTotals["netPurchases"]>[number];
type Eligible = { category: string; paise: number };

// The engine supplies the reviewed flexible amount. Require independent evidence
// from scoped, refund-adjusted purchases before proposing a change in behaviour.
export function savingsReview(purchases: Purchase[], eligible: Eligible[] | null, kinds: Record<string,string>, today: string) {
  const groups = new Map<string,Purchase[]>();
  const uncertain = new Set<string>();
  const allowed = new Map((eligible ?? []).map(e=>[e.category,e.paise]));
  for (const p of purchases) {
    const {row:r,paise} = p;
    const c = r.category;
    const approved=eligible===null ? (kinds[c]==="Flexible" || ["Dining","Food","Shopping","Entertainment","Personal Care"].includes(c)) : allowed.has(c);
    if (!approved || (kinds[c] && kinds[c]!=="Flexible") ||
      /^(other|rent|groceries|medicine|health|medical|utilities|insurance|education|bills|emi|loan|income|refund)$|transfer|investment|withdrawal|settlement/i.test(c.trim())) continue;
    if (r.needsReview) { if(eligible!==null)uncertain.add(c); continue; }
    if (r.deletedAt || r.direction==="credit" || (r.meaning && r.meaning!=="spending") ||
        !Number.isSafeInteger(paise) || paise<=0 || !r.date || r.date>today) continue;
    const a = groups.get(c) || [];
    a.push(p);
    groups.set(c,a);
  }
  return Array.from(groups).flatMap(([category,items])=>{
    if (uncertain.has(category) || items.length<2) return [];
    items.sort((a,b)=>a.paise-b.paise);
    const midpoint=items[Math.floor((items.length-1)/2)].paise;
    const usual=items.filter(i=>i.paise<=2*midpoint);
    const days=new Set(usual.map(i=>i.row.date));
    if(days.size<2) return [];
    const base=usual.reduce((s,i)=>s+i.paise,0);
    if(base<1000 || (eligible!==null && base!==allowed.get(category))) return [];
    const typical=usual[Math.floor((usual.length-1)/2)].paise;
    // At most one lower-median purchase, at most 10% of the reviewed base.
    // A smaller bill, rather than skipping an entire meal, may cover this.
    const cut=Math.floor(Math.min(typical,base/10)/100)*100;
    if(cut<100) return [];
    const dates=Array.from(days).sort();
    const span=1+(Date.parse(dates.at(-1)!)-Date.parse(dates[0]))/86400000;
    if(!Number.isFinite(span)) return [];
    const weekly=Math.floor(cut/Math.ceil(span/7)/100)*100;
    return [{category,count:usual.length,days:days.size,base,typical,cut,weekly,
      excluded:items.length-usual.length,span}];
  }).sort((a,b)=>b.cut-a.cut || a.category.localeCompare(b.category)).slice(0,3);
}
