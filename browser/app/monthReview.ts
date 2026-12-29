/** Values are integer paise. Today's purchases are already deducted from room.
 * Reconstruct the start-of-day allowance, then deduct today's purchases once. */
export function paydayAllowance(room:number, spentToday:number, days:number, price=0) {
  if (!Number.isInteger(days) || days < 1) throw new RangeError("Missing payday");
  const allowance=Math.max(0,Math.floor((room+spentToday)/days));
  const todayLeft=Math.max(0,allowance-spentToday-price);
  const tomorrow=days>1?Math.max(0,Math.floor((room-price-todayLeft)/(days-1))):null;
  return {allowance,todayLeft,tomorrow,shortfall:Math.max(0,price-room)};
}

/** Open months compare equal elapsed days. Closed months compare entire cycles. */
export function comparisonWindows(month:string,today:string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>today.slice(0,7)) return null;
  const [y,m]=month.split("-").map(Number);
  const last=new Date(Date.UTC(y,m,0)), prior=new Date(Date.UTC(y,m-1,0));
  const previous=prior.toISOString().slice(0,7);
  const open=month===today.slice(0,7)&&today<last.toISOString().slice(0,10);
  const sharedDays=open?Math.min(Number(today.slice(8)),prior.getUTCDate()):0;
  const end=(ym:string,date:Date)=>ym+"-"+String(sharedDays||date.getUTCDate()).padStart(2,"0");
  return {from:month+"-01",to:end(month,last),priorFrom:previous+"-01",priorTo:end(previous,prior),sharedDays};
}

export function categoryChanges(now:[string,number][],prior:[string,number][]) {
  const current=new Map(now),previous=new Map(prior);
  return [...new Set([...current.keys(),...previous.keys()])].map(name=>{
    const after=current.get(name)??0,before=previous.get(name)??0;
    return {name,after,before,difference:after-before};
  }).filter(x=>x.difference!==0).sort((a,b)=>Math.abs(b.difference)-Math.abs(a.difference)||a.name.localeCompare(b.name));
}
