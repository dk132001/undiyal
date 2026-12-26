import {statementFile} from './parser.js';
const $=s=>document.querySelector(s);
const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
let rows=[],version=0;
const money=p=>(p/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
function clear(){
 version++;rows=[];$('#query').value='';$('#file').value='';
 for(const s of ['#stats','#list','#tip','#categories'])$(s).replaceChildren();
 $('article').hidden=true;$('#status').textContent='Session cleared. Open a statement to start again.';
}
addEventListener('pagehide',clear);
addEventListener('pageshow',e=>{if(e.persisted)clear()});
$('#clear').onclick=()=>{clear();location.reload()};
const amount=s=>{
 const v=(s||'').replace(/[₹,\s]/g,'');
 if(!v||v==='-')return 0;
 if(!/^[+-]?\d{1,10}(\.\d{1,2})?$/.test(v))throw Error();
 return Math.round(Number(v)*100);
};
function parse(csv){
 const {data,errors}=Papa.parse(csv,{skipEmptyLines:"greedy"});
 if(errors.some(e=>e.type==='Quotes'))throw Error();
 const head=data.shift().map(s=>s.toLowerCase().replace(/[^a-z]/g,''));
 const col=(...names)=>head.findIndex(h=>names.includes(h));
 const ix=col("description","narration","particulars","item","merchant","transactiondetails"),date=col("date","txndate","transactiondate","valuedate"),debit=col("debit","withdrawal","withdrawals","withdrawalamt","withdrawalamount","debitamount","debitamt"),credit=col("credit","deposit","deposits","depositamt","depositamount","creditamount","creditamt"),amt=col("amount"),type=col("type","direction","drcr","transactiontype");
 if(!data.length||data.length>10000||ix<0||date<0||(debit<0&&amt<0))throw Error();
 return data.map(r=>{
 if(r.length!==head.length||!r[date].trim()||!r[ix].trim())throw Error();
 let d=amount(r[debit]),c=amount(r[credit]);
 if(debit<0){
 const v=amount(r[amt]),t=r[type]?.trim().toLowerCase();
 if(t==='dr'||t==='debit')d=Math.abs(v);
 else if(t==='cr'||t==='credit')c=Math.abs(v);
 else throw Error();
 }
 if(d<0||c<0||!!d===!!c)throw Error();
 const raw=r[ix].trim(),vpa=raw.match(/[\w.-]+@[\w.]+/)?.[0];
 const key=(vpa||raw).toLowerCase();
 const category=/\b(swiggy|zomato|cafe|restaurant|chai)\b/i.test(raw)?"Dining":/\b(uber|ola|metro|irctc)\b/i.test(raw)?"Travel":/\b(dmart|blinkit|zepto|bigbasket)\b/i.test(raw)?"Groceries":"Other";
 return {raw,key,date:r[date],d,c,category};
 });
}
function summary(){
 const debits=rows.filter(r=>r.d),total=debits.reduce((a,r)=>a+r.d,0),inc=rows.reduce((a,r)=>a+r.c,0);
 $('#stats').replaceChildren();$('#categories').replaceChildren();
 for(const [label,value] of [['Money out',total],['Money in',inc],['Net flow',inc-total]]){
 const box=el('div',label);box.append(el('strong',money(value)));$('#stats').append(box);
 }
 const cats=new Map();
 for(const r of debits)cats.set(r.category,(cats.get(r.category)||0)+r.d);
 for(const [cat,value] of [...cats].sort((a,b)=>b[1]-a[1])){
 const row=el('div',cat);row.className='line';row.append(el('strong',money(value)));$('#categories').append(row);
 }
 const dining=debits.filter(r=>r.category==='Dining');
 $('#tip').textContent=dining.length>1?'If you spent 10% less on dining over a similar period, you could free up '+money(Math.floor(cats.get('Dining')/10))+'.':'Review your payments below. Check suggested labels before relying on totals.';
}
function review(){
 const q=$('#query').value.trim().toLowerCase(),groups=new Map();
 for(const r of rows)if(r.d){if(!groups.has(r.key))groups.set(r.key,[]);groups.get(r.key).push(r)}
 $('#list').replaceChildren();
 for(const [key,list] of [...groups].sort((a,b)=>b[1].length-a[1].length)){
 if(!list.some(r=>r.raw.toLowerCase().includes(q)))continue;
 const row=el('div',''),details=el('details',''),input=el('input','');
 row.className='line';details.append(el('summary',key+' · '+list.length+' · '+money(list.reduce((n,r)=>n+r.d,0))));
 for(const r of list)details.append(el('small',r.date+' · '+r.raw+' · '+money(r.d)));
 input.value=list[0].category;input.autocomplete='off';input.spellcheck=false;input.maxLength=40;input.setAttribute('aria-label','Category');
 input.onchange=()=>{for(const r of list)r.category=input.value.trim()||'Other';input.value=list[0].category;summary()};
 row.append(details,input);$('#list').append(row);
 }
}
$('#query').oninput=review;
$('#file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;clear();const v=version;
 $('#status').textContent='Reading on this device…';
 try{
 if(!/\.(pdf|csv)$/i.test(file.name))throw Error();
 const p=await statementFile(file,{allowUnsigned:false});
 const text=p.kind==='csv'?await file.text():p.body;
 if(v!==version)return;
 if(typeof text!=='string')throw Error();
 const parsed=parse(text);
 if(p.openingPaise!=null&&parsed.reduce((a,r)=>a+r.c-r.d,p.openingPaise)!==p.closingPaise)throw Error();
 rows=parsed;summary();review();$('article').hidden=false;
 $('#status').textContent=rows.length+' payments · '+(p.openingPaise!=null?'Balances verified':p.omitted?'Partial preview · '+p.omitted+' lines omitted. Check totals.':'Check totals against the original.');
 }catch{if(v===version){clear();$('#status').textContent='Could not verify this format. Try an unlocked text PDF or a CSV with Date, Description, Debit, Credit.'}}
};