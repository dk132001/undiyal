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
 bky:"bakery",restau:"restaurant",sprmkt:"supermarket",mlgai:"maligai",jwlrs:"jewellery",
 rstrnt:"restaurant",phrm:"pharmacy",mdcl:"medical",provns:"provisions",bkyry:"bakery",
 மளிகை:"grocery",மருந்தகம்:"pharmacy",மருத்துவமனை:"hospital",உணவகம்:"restaurant",பேக்கரி:"bakery",பெட்ரோல்:"petrol"
}));
// Compact shop suffixes are useful within VPAs; a clipped display name
// alone is weaker evidence, so leave those to checkPayee.
const shopSuffix=/^[a-z]{3,30}(grcry|phrmcy|medcls|sprmkt|suprmkt|rstrnt|mlgai|provns)\d{0,4}$/;
const personalName=/^(?:mr|mrs|smt|shri|miss|ms|thiru)\.?\s+[\p{L}\p{M}]{2}/iu;
// Only distinctive merchant terms may match inside a compact UPI handle.
const compounds="supermarket maligai angadi pharmacy medicals hospital diagnostics bakery bakers sweets restaurant unavagam mess foods catering biryani biriyani textiles travels cabs petrol petroleum fuels motors garage tyres workshop dairy groceries grocers provisions vegetables footwear garments electronics salon stationery".split(" ");
export function safeWords(text:string){
 const words=new Set<string>();
 for(const token of text.normalize().toLowerCase().split(/[^\p{L}\p{M}0-9]+/u)){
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
// Curated Sarvam 105B vocabulary. Inputs were fixed public shop types and brands.
// Suggestions only. Never look up a statement, transfer ID or unknown word remotely.
const shopTypes:Record<string,string>={
  "Groceries": "bbdaily bigbasket bigbazaar countrydelight dairyfarm dmart dmartready fruitshop generalstores groceriesstore groceryshop hypermarket instamart jiomart kaaykari maligai maligaiangadi maligais malikai milkbooth milkshop milkybasket provisions provisionstore reliancefresh smartbazaar starbazaar supermarket supermarketstore supermart superstores swiggyinstamart uzhavarsandhai vegetablemarket zepto zeptocafe",
  "Dining": "anandabhavan bakeryhouse barbequenation burgerking cakehouse cakes cakeshop canteen canteenrestaurant catering chaipoint chayos chocolatehouse coffeehouse coffeetea dominos easydiner eatery eatsure foodcourt foodservices freshmenu fruitjuice hotelandrestaurant hotelmess hotelrestaurant icecreamparlour juicejuice kitchen kitchens mcdonalds messhall messhouse nonvegrestaurant pizzahut pizzahutindia restaurant restaurants restaurent restorant restrnt rstnt saravanabhavan savouries starbucks swiggy teacoffee tiffins vegetarian vegfood vegmess vegrestaurant zomato",
  "Shopping": "bookstall croma decathlon departmentalstore departmentstore deptstore deptstores electronics firstcry footwear garments jewellers jewellery meesho myntra paytmmall readymades snapdeal stationery tatacliq textiles vijaysales",
  "Health": "apollopharmacy bloodtest dentalcare dentalclinic diagnosticcentre diagnostics drugstore eyehospital hospital hospitals medicalcenter medicalcentre medicals medicalshop medicalstore medplus medstore netmeds nursinghome pharma pharmaceuticals pharmacy pharmacycentre pharmacyshop pharmeasy practo scanlab",
  "Travel": "abhibus buspass busticket cabservice chennaimetro goibibo irctc makemytrip metrorail nammayatri olacabs railconnect railways rapido redbus tnsta tnstc tnstdc travels uberindia",
  "Entertainment": "bookmyshow cinemas movietickets multiplex pvrinox",
  "Subscriptions": "broadband cabletv fibernet jiofiber recharge subscription",
  "Bills": "bescom electricity tamilnaduelectricity tangedco tnpower utilitybill",
  "Fuel": "bharatpetroleum diesel fuels fuelstation hindustanpetroleum indianoil petrolbunk petrolpump",
  "Food": "bakers bakery bakes bakeshop biriyani biryani coffeebar coffeeshop cooldrinks fastfood fastfoods foodstall homefoods hotchips hotelbakery icecream icecreams juicepark kaapi kaffee messfoods snacks snacksbar sweetshop sweetstall teashop teastall teatime tiffincenter tiffincentre unavagam unavakam",
  "Vehicle & parts": "automobiles autoservice autospare autospares carwash tyrecentre tyres",
  "Personal Care": "beautyparlour fitnessstudio gymnasium laundromat salon saloon",
  "Education": "collegefees schoolfees tuitionfees"
};
const offlineTerms=new Map<string,string>();
for(const [category,list] of Object.entries(shopTypes))for(const word of list.split(" "))offlineTerms.set(word,dictionary.get(word)||category);
const shopEndings=[...offlineTerms.keys()].filter(w=>w.length>=6).sort((a,b)=>b.length-a.length);
const processor=/^(?:paytm|bharatpe|phonepe|gpay|razorpay|payu|pine|cashfree|billdesk|googlepay)/i;
function icici(raw:string){
 const [mode,ref,memo,addr,bank]=raw.toLowerCase().split("/").map(t=>t.trim());
 if(mode!=="upi"||!/^\d{6,}$/.test(ref)||!addr||!bank||bank.includes("@")||(!bank.includes("bank")&&!raw.endsWith("/")))return;
 return {local:addr.split("@")[0],memo};
}
function merchantTerms(text:string){
 const tokens=text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
 const matches=new Set<string>();
 for(const [idx,token] of tokens.entries()){
   const word=token.replace(/\d+$/,"");
   if(!word||processor.test(word)||/thangamaa?ligai$/.test(word))continue;
   for(const variant of [word,word+(tokens[idx+1]||"")]){
     const term=offlineTerms.has(variant)?variant:variant===word&&shopEndings.find(s=>word.length>=s.length+3&&word.endsWith(s));
     if(term) matches.add(offlineTerms.get(term)!);
   }
 }
 return matches;
}
export function iciciTitle(raw:string){
 const address=icici(raw);
 if(!address)return "";
 const stem=address.local.replace(/[._-]+/g," ").replace(/\d+/g," ").trim();
 if(processor.test(stem)||!stem||stem.length<3||stem.length>26||/^[a-f\d]{8,}$/i.test(address.local))return "UPI payee";
 return stem.replace(/\b[a-z]/g,s=>s.toUpperCase());
}
// History remains tentative: a recipient can serve more than one purpose.
export function historyHints(rows:Row[]){
 const found=new Map<string,Set<string>>();
 for(const r of rows){
  const key=r.merchantKey;
  if(!key||r.deletedAt||r.direction==="credit"||r.needsReview||!r.category||r.category==="Other"||key.includes("|exact:"))continue;
  const labels=found.get(key)||new Set<string>();labels.add(r.category);found.set(key,labels);
 }
 return (r:Row)=>{
  const labels=found.get(r.merchantKey||"");
  if(labels?.size!==1)return "";
  const c=[...labels][0];
  return /transfer|investment|cash withdrawal|settlement|income|refund/i.test(c)?"":c;
 };
}
export function localHint(title:string,rows:Row[]){
 if(personalName.test(title.trim()))return "";
 const matches=new Set<string>();
 for(const r of rows){
  if(personalName.test((r.payee||"").trim()))return "";
  const raw=r.originalNarration||r.item||"";
  const address=icici(raw);
  const evidence=address?[address.local,address.memo]:[title,...Array.from(raw.matchAll(/([a-z0-9._-]+)@/gi),m=>m[1])];
  for(const part of evidence)for(const category of merchantTerms(part))matches.add(category);
  for(const vpa of (r.originalNarration||r.item||"").toLowerCase().matchAll(/\b([a-z0-9]+)@[a-z0-9]+\b/g)){
   const suffix=shopSuffix.exec(vpa[1])?.[1];
   const category=suffix&&dictionary.get(expansions.get(suffix)||"");
   if(category)matches.add(category);
  }
  // Remove reference prefixes, domain names and long numeric identifiers before matching.
  const text=(address?[address.local,address.memo]:[title,r.payee,r.item,r.originalNarration,r.memo]).join(" ")
    .replace(/@[^/\s]+/g," ").replace(/\b(?:upi|ici)[a-f0-9]{32}/gi," ").replace(/\b\d{8,}(?=[a-z])/gi," ");
  for(const word of safeWords(text)){const category=dictionary.get(word);if(category)matches.add(category)}
 }
 return matches.size===1?[...matches][0]:"";
}

// Alias matches are only proposals. Never merge identities, transfer learned
// rules across accounts, or learn from unconfirmed model output.
function alias(row:Row,display:string){
 if(icici(row.originalNarration||row.item)||personalName.test(display.trim())||personalName.test((row.payee||"").trim()))return "";
 const name=display.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\d]+/gu," ").trim();
 if(name.length===10 || name.length<8 || !name.includes(" ") || /\d|\b(upi|payment|unknown|transfer|bank|merchant|paytm|phonepe|no remark)\b/.test(name))return "";
 return JSON.stringify([row.accountId||"default",name]);
}
export function learnedAliases(history:Row[],rules:CategoryRule[],title:(r:Row)=>string){
 const explicit=new Map(rules.filter(r=>!r.memo&&!/^(other|personal transfer|transfer|self transfer)$/i.test(r.category)).map(r=>[r.payee,r.category]));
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
 if((personalName.test(label)||rows.some(r=>personalName.test((r.payee||"").trim())))&&rows.every(r=>/^upi[/-]/i.test(r.originalNarration||r.item||"")))
   return {category:"Personal transfer",reason:"Individual payee · was this a transfer or a purchase?"};
 const short=rows.map(r=>icici(r.originalNarration||r.item));
 const cards=rows.every(r=>/^(?:vps|pos|vin|ips)\//i.test(r.originalNarration||r.item));
 if(cards || short.some(Boolean)){
  const possible=new Set<string>();
  const inputs=cards?[label]:short.flatMap(a=>a?[a.local,a.memo]:[]);
  for(const input of inputs){
   if(processor.test(input))continue;
   const stem=input.replace(/[0-9._ -]+$/,"");
   // Weak fragments are prompts only. Never add them to the bulk selector.
   if(/(?:^|[._ -]|[a-z]{3,})tea(?:$|[._ -]|shop|stall|time|point|house|cafe)/.test(stem)&&!/(?:steak|team|steam)/.test(stem))possible.add("Food");
   if(/(?:^|[._ -]|[a-z]{3,})mart(?:$|[._ -])/.test(stem)&&!stem.includes("smart"))possible.add("Groceries");
   if(/(?:^|[._ -])(?:petrol|fuel|oil)(?:$|[._ -])/.test(stem))possible.add("Fuel");
   const last=stem.split(/[._ -]+/).at(-1)||"";
   if(last.length>=4&&last.length<stem.length&&stem.length>=8){
     for(const [word,category] of offlineTerms)
       if(word.length>last.length && word.startsWith(last))possible.add(category);
   }
  }
  if(possible.size===1)return {category:[...possible][0],reason:"Partial shop word · verify before applying"};
  if(short.some(Boolean))return undefined;
 }
 if(label.length===10){
  const tail=label.split(/\s+/).at(-1)||"";
  if(tail.length>=3&&tail.length<label.length&&/^[a-z]+$/.test(tail)){
   const categories=new Set([...dictionary].filter(([term])=>term.length>tail.length&&term.startsWith(tail)).map(([,category])=>category));
   if(categories.size===1)return {category:[...categories][0],reason:"Shortened shop name · check the match"};
  }
 }
 return undefined;
}
