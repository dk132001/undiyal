import keywords from "./sarvamKeywords.json";
import extended from "./sarvamExtended.json";
import type {Row,CategoryRule} from "./components/types";

// Both dictionaries were generated from public terms, never from a statement.
const dictionary=new Map(Object.entries({...extended,...keywords}));
for(const ambiguous of "hotel stores mart personal transfer auto gas fresh mobile water hotelwear family peer friend care service scan agency enterprises traders premium rentals filling bazaar market palam repair fancy lab".split(" "))dictionary.delete(ambiguous);
const expansions=new Map(Object.entries({
 hosp:"hospital",medcl:"medical",pharm:"pharmacy",resto:"restaurant",restnt:"restaurant",restaur:"restaurant",
 suprmkt:"supermarket",grcry:"grocery",groc:"grocery",bpcl:"petrol",hpcl:"petrol",iocl:"petrol",fuelstn:"fuel",
 amzn:"amazon",flpkrt:"flipkart",swggy:"swiggy",trvl:"travels",bband:"broadband",schl:"school",clg:"college",
 mdcls:"medicals",medicalsstore:"medicals",phrmcy:"pharmacy",bnkpetrol:"petrol",trvls:"travels",
 bky:"bakery",restau:"restaurant",sprmkt:"supermarket",mlgai:"maligai",jwlrs:"jewellery"
}));
// Only distinctive merchant terms may match inside a compact UPI handle.
const compounds="supermarket maligai angadi pharmacy medicals hospital diagnostics bakery bakers sweets restaurant unavagam mess foods catering biryani biriyani textiles travels cabs petrol petroleum fuels motors garage tyres workshop dairy groceries grocers provisions vegetables footwear garments electronics salon stationery".split(" ");
export function safeWords(text:string){
 const words=new Set<string>();
 for(const token of text.toLowerCase().split(/[^a-z0-9]+/)){
  const word=expansions.get(token)||token;
  if(dictionary.has(word))words.add(word);
  else if(/^[a-z]{5,40}\d{0,5}$/.test(word)){
   const stem=word.replace(/\d+$/,"");
   for(const term of compounds){
    if(stem===term || (stem.length>=term.length+3 && stem.endsWith(term)&&!["business","fitness","wellness","awareness","access","express","address","illness","success","progress","process","happiness","darkness"].includes(stem)))words.add(term);
   }
  }
 }
 return [...words];
}
export function localHint(title:string,rows:Row[]){
 const matches=new Set<string>();
 for(const r of rows){
  // Remove reference prefixes, domain names and long numeric identifiers before matching.
  const text=[title,r.payee,r.item,r.originalNarration,r.memo].join(" ")
    .replace(/@[^/\s]+/g," ").replace(/\b(?:upi|ici)[a-f0-9]{32}/gi," ").replace(/\b\d{8,}(?=[a-z])/gi," ");
  for(const word of safeWords(text)){const category=dictionary.get(word);if(category)matches.add(category)}
 }
 return matches.size===1?[...matches][0]:"";
}

// Alias matches are only proposals. Never merge identities, transfer learned
// rules across accounts, or learn from unconfirmed model output.
function alias(row:Row,display:string){
 const name=display.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\d]+/gu," ").trim();
 if(name.length===10 || name.length<8 || !name.includes(" ") || /\d|\b(upi|payment|unknown|transfer|bank|merchant|paytm|phonepe|no remark)\b/.test(name))return "";
 return JSON.stringify([row.accountId||"default",name]);
}
export function learnedAliases(history:Row[],rules:CategoryRule[],title:(r:Row)=>string){
 const explicit=new Map(rules.filter(r=>!r.memo&&r.category!=="Other").map(r=>[r.payee,r.category]));
 const seen=new Map<string,Set<string>>();
 for(const r of history){
  if(r.deletedAt||r.direction==="credit"||!r.merchantKey||r.needsReview)continue;
  const category=explicit.get(r.merchantKey);
   if(!category)continue;
   const key=alias(r,title(r));
   if(!key)continue;
  const choices=seen.get(key)||new Set<string>();
  choices.add(category);if(r.category!==category)choices.add(r.category);
  seen.set(key,choices);
 }
 return (r:Row)=>{
  const choices=seen.get(alias(r,title(r)));
  return choices?.size===1?[...choices][0]:"";
 };
}

// A personal name tells us who received money, never what was bought.
// These tentative prompts require a separate click, even during bulk review.
export function checkPayee(title:string,rows:Row[]){
 const label=title.toLowerCase().trim();
 if(/^(mr|mrs|smt|shri|miss|ms)\.?\s+\p{L}{2}/u.test(label)&&rows.every(r=>/^upi[/-]/i.test(r.originalNarration||r.item||"")))
   return {category:"Personal transfer",reason:"Individual payee · was this a transfer or a purchase?"};
 if(label.length===10){
  const tail=label.split(/\s+/).at(-1)||"";
  if(tail.length>=3&&tail.length<label.length&&/^[a-z]+$/.test(tail)){
   const categories=new Set([...dictionary].filter(([term])=>term.length>tail.length&&term.startsWith(tail)).map(([,category])=>category));
   if(categories.size===1)return {category:[...categories][0],reason:"Shortened shop name · check the match"};
  }
 }
 return undefined;
}
