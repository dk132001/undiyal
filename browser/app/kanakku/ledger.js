import { reference } from "./merge.js";
export const excluded = new Set([
  "Credit Bill",
  "Self transfer",
  "Currency exchange",
]);
export function merchant(name) {
  const text = name
    .replace(
      /^(?:UPI\/(?:DR\/|CR\/)?\d+\/|(?:VPS|VIN|IPS|IIN|POS|ECOM|CARD)[ /:-]+)/i,
      "",
    )
    .replace(
      /^(?:(?:razorpay|payu(?:money)?|cashfree|billdesk|paypal|rzp|ccavenue|paytm|phonepe|bharatpe|upi|p2m|purchase|txn|payment|to|refund|reversal|reversed|return)[*:/.\s_-]+)+/i,
      "",
    )
    .replace(
      /(?:\b(?:refund|reversal|reversed|return)\b|[@/|].*|\s+\d{5,}.*)/gi,
      " ",
    )
    .trim();
  return text.replace(/[.*_ -]+/g, " ").trim();
}
export function merchantId(name) {
  const value = merchant(name).toLowerCase();
  if (
    /^upi\//i.test(name) ||
    !/[a-z]{3}/i.test(value) ||
    /^(?:upi|transfer|cash|atm|neft|imps|salary|payment|purchase|debit|card|other|unknown|pos)\b/i.test(
      value,
    )
  )
    return "";
  return "merchant: " + value;
}
export function ledger(statement) {
  const byRef = new Map(),
    byMerchant = new Map(),
    net = [];
  const remember = (map, k, row) => {
    if (!k) return;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  };
  for (const r of [...statement].sort(
    (a, b) => a.time - b.time || a.amount - b.amount,
  )) {
    delete r.offset;
    if (excluded.has(r.category)) continue;
    const ref = reference(r),
      name = merchant(r.name).toLowerCase();
    const id = r.account || "";
    if (r.amount < 0) {
      const entry = { r, left: -r.amount };
      if (ref) remember(byRef, id + "|" + ref, entry);
      if (
        name.length >= 3 &&
        !/^(upi|payment|refund|credit|transfer|unknown|reversal)$/.test(name)
      )
        remember(byMerchant, id + "|" + name, entry);
    } else if (r.category === "Refund") {
      const candidates =
        (ref && byRef.get(id + "|" + ref)) ||
        byMerchant.get(id + "|" + name) ||
        [];
      const eligible = candidates.filter((x) => x.left >= r.amount);
      const match =
        eligible.find((x) => x.left === r.amount) || eligible.at(-1);
      if (match) {
        match.left -= r.amount;
        r.offset = match.r.category;
      }
    }
    net.push(r);
  }
  return net;
}
export function signedExpenses(rows) {
  return rows
    .filter((r) => r.amount < 0 || r.category === "Refund")
    .map((r) => (r.offset ? { ...r, category: r.offset } : r));
}
export function alertRow(text) {
  if (/\b(?:otp|one.time.password|verification code|pin)\b/i.test(text))
    throw Error("Do not paste PINs or verification codes.");
  const amount = text.match(/(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
  const name = text
    .match(
      /\b(?:to|at|from|towards)\s+([^\n]+?)(?=\s+(?:on|via|ref|upi ref|avl|bal|available|utr|txn)\b|[.;]\s|$)/i,
    )?.[1]
    ?.replace(/[.]$/, "");
  const ref = text.match(
    /(?:UTR|RRN|(?:UPI\s*)?Ref(?:erence)?|Txn\s*ID)(?:\s*(?:No|ID))?[\s.:#-]*([a-z0-9]{6,32})/i,
  )?.[1];
  const day = text.match(
    /\b\d{1,4}[/-](?:\d{1,2}|[a-z]{3})[/-]\d{2,4}\b/i,
  )?.[0];
  if (
    !amount ||
    !/\b(debited|credited|paid|sent|received|spent|withdrawn)\b/i.test(text)
  )
    throw Error("Include the amount and payment direction from a bank alert.");
  return {
    day,
    name,
    amount: amount.replaceAll(",", ""),
    ref,
    credit: /\b(?:credited|received)\b/i.test(text),
  };
}
