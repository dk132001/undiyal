import { train } from "./model.js";
import { excluded, merchant, merchantId } from "./ledger.js";
import { reference } from "./merge.js";
export function upiKey(name) {
  const raw = name.trim().toLowerCase();
  const handleText = raw.startsWith("upi-")
    ? raw.replace(/^upi-.*-([a-z0-9_.]+@)/, "$1").replace(/^upi-/, "")
    : raw;
  const match =
    handleText.match(
      /(?:^|[\s/:|])([a-z0-9_.-]{2,}@[a-z][a-z0-9.]{1,})(?=$|[^a-z0-9.])/i,
    ) || raw.match(/(?:^|[-])([a-z0-9_.]+@[a-z][a-z0-9.]{1,})\b/i);
  const id =
    match?.[1]?.replace(/\.+$/, "") ||
    (/^upi\//.test(raw) && !/^upi\/(?:dr|cr)\//.test(raw)
      ? raw.split("/")[3]?.trim()
      : "");
  return id &&
    id.length >= 5 &&
    !/^(upi|paytm|phonepe|bharatpe|merchant)(@|$)/.test(id) &&
    !/^\d+$/.test(id)
    ? id
    : "";
}
const extra = {
  "Currency exchange": [
    "#557796",
    "banknote",
    /\b(?:forex conversion|currency exchange|currency conversion|fx conversion|foreign exchange conversion)\b/i,
  ],
  "Self transfer": [
    "#667987",
    "arrow-up-right",
    /\b(?:self transfer|own account transfer|transfer to self)\b/i,
  ],
  "Credit Bill": [
    "#8371ae",
    "banknote",
    /\b(?:credit card (?:bill|payment|autopay)|cc bill|cc payment|ccbill|credclub|credpay)\b/i,
  ],
  "Loan EMI": [
    "#9871b3",
    "banknote",
    /\b(?:emi|loan repayment|loan instalment|loan installment)\b/i,
  ],
  Investments: [
    "#318277",
    "banknote",
    /mutual fund|zerodha|groww|kuvera|smallcase|upstox|\b(?:sip|nps|ppf|elss)\b/i,
  ],
  Subscriptions: [
    "#5d63c1",
    "tv",
    /netflix|spotify|hotstar|youtube premium|prime video|sonyliv|subscription|apple\.com\/bill/i,
  ],
  Fuel: [
    "#318787",
    "car",
    /petrol|diesel|fuel|filling station|indian ?oil|bharat ?petr|hpcl|bpcl|iocl/i,
  ],
  Travel: [
    "#199baa",
    "car",
    /irctc|makemytrip|redbus|goibibo|airbnb|cleartrip|indigoair|air india|flight ticket|railway ticket|hotel booking/i,
  ],
  Rent: ["#b79448", "house", /\b(?:rent|rental payment)\b/i],
  Insurance: ["#b78868", "banknote", /insurance|policybazaar|\blic premium\b/i],
  "Mobile & Internet": [
    "#4573bc",
    "tv",
    /broadband|jiofiber|jio prepaid|airtel recharge|mobile recharge|mobile bill|postpaid|internet bill/i,
  ],
  "Home & repairs": [
    "#a68a63",
    "house",
    /plumb(?:er|ing)|carpentry|housekeeping|house maintenance|furniture|home repair/i,
  ],
  Fitness: [
    "#7fac43",
    "circle-help",
    /\b(?:gym|yoga|fitness|cultfit|cultpass)\b/i,
  ],
  Pets: ["#a99a4a", "circle-help", /veterinary|pet food|pet care|pet clinic/i],
  Gifts: ["#cc6594", "shopping-bag", /\bgifts?\b|wedding present/i],
  Donations: ["#cc779e", "banknote", /donation|charity|charitable/i],
  Lent: [
    "#7776ae",
    "arrow-up-right",
    /\b(?:lent|loan to friend|money lent)\b/i,
  ],
  Family: ["#809442", "house", /family support|family allowance/i],
  Business: [
    "#586494",
    "shopping-bag",
    /office supplies|business expense|vendor invoice/i,
  ],
};
const incoming = ["Salary", "Interest", "Refund", "Cashback", "Income"];
const labels = {
  Dining: "Food & Drinks",
  Bills: "Bills & utilities",
  Cash: "Cash withdrawal",
  "Bank fees": "Bank charges",
};
const label = (k) => labels[k] || k;
const categories = {
  ...extra,
  Groceries: [
    "#53845a",
    "shopping-cart",
    /grocery|groceries|market|whole foods|walmart|trader joe|aldi|bigbasket|blinkit|dmart|tesco|kroger|supermart|zepto/i,
  ],
  Dining: [
    "#c18324",
    "utensils",
    /restaurant|pizza|coffee|cafe|starbucks|swiggy|zomato|eats|burger|kfc|food|diner|bakery|doordash|grill/i,
  ],
  Shopping: [
    "#ac5f46",
    "shopping-bag",
    /amazon|amzn|flipkart|myntra|target|nike|store|ikea|fashion/i,
  ],
  Transport: [
    "#477996",
    "car",
    /uber|lyft|fuel|petrol|metro|taxi|shell|rail|parking|\bola\b|transit|gas station/i,
  ],
  Bills: [
    "#ecbb46",
    "house",
    /\brent\b|electric|water bill|phone bill|utility|internet|broadband|insurance|airtel recharge|verizon/i,
  ],
  Entertainment: [
    "#77a3ed",
    "tv",
    /netflix|spotify|movie|cinema|disney|youtube|hulu/i,
  ],
  Healthcare: [
    "#dc7391",
    "shopping-bag",
    /\b(?:hos(?:pi\w*)?|clinic|pharmacy|medical|apollo hospitals|medplus)\b/i,
  ],
  "Vehicle & parts": [
    "#4086ac",
    "car",
    /\b(?:parts|audi|bmw|porsche|crv|car wash(?:ing)?|bike|activa|automotive|autom|tyres?|towing|toing|engine oil|car repair|c class|wheel alignment|brake pads?|fastag)\b/i,
  ],
  Taxes: ["#9c6d45", "banknote", /\b(?:gst|income tax|tds)\b/i],
  Cash: ["#556878", "banknote", /^(?:ATM|NFS|cash withdrawal)\b/i],
  Transfer: [
    "#9570c1",
    "arrow-up-right",
    /^(?:NEFT|IMPS|TRFR|RTGS|MMT\/IMPS)\b/i,
  ],
  "Bank fees": [
    "#885772",
    "banknote",
    /\b(?:bank charges?|atm charges?|sms charges?|annual fee|service charges?|debit card fee)\b/i,
  ],
  Education: [
    "#627fc3",
    "shopping-bag",
    /\b(?:tuition|school fees?|college fees?|course fee)\b/i,
  ],
  "Personal care": [
    "#bd76c1",
    "shopping-bag",
    /\b(?:salon|haircut|barber|spa)\b/i,
  ],
  "Needs review": ["#a6a4b4", "circle-help"],
  Other: ["#9a99ac", "circle-help"],
  Salary: ["#27977b", "banknote"],
  Interest: ["#27977b", "banknote"],
  Refund: ["#27977b", "banknote"],
  Cashback: ["#27977b", "banknote"],
  Income: ["#27977b", "banknote"],
};
const keys = Object.keys(categories);
const outgoing = keys
  .filter((k) => !incoming.includes(k))
  .sort((a, b) => label(a).localeCompare(label(b)));
function classify(r, mappings = new Map(), suggestion) {
  const movement = ["Self transfer", "Currency exchange", "Credit Bill"].find(
    (k) => extra[k][2].test(r.name),
  );
  if (movement && r.amount > 0 && !/refund|reversal/i.test(r.name))
    return movement;
  if (r.amount > 0) {
    if (/refund|reversal|reversed/i.test(r.name)) return "Refund";
    if (/cashback|cash back/i.test(r.name)) return "Cashback";
    if (/\b(?:salary|payroll)\b/i.test(r.name)) return "Salary";
    if (/interest|int\.? pd|int\.? cr/i.test(r.name)) return "Interest";
    if (extra["Self transfer"][2].test(r.name)) return "Self transfer";
    return "Income";
  }
  const saved = mappings.get(upiKey(r.name) || merchantId(r.name));
  if (keys.includes(saved) && saved !== "Income") return saved;
  if (movement) return movement;
  if (suggestion && keys.includes(suggestion)) return suggestion;
  const parts = r.name.split("/");
  const upi = /^upi$/i.test(parts[0]);
  const card = /^(vps|ips|vin|iin)$/i.test(parts[0]);
  const text = upi
    ? /^(dr|cr)$/i.test(parts[1])
      ? parts
          .slice(3)
          .filter((p) => !p.includes("@"))
          .join(" ")
      : parts[2] || ""
    : card
      ? parts[1] || ""
      : r.name;
  const vendor = upi ? (upiKey(r.name) || parts[3] || "").split("@")[0] : text;
  const shop = merchant(vendor) || vendor;
  const brand = shop.toLowerCase().replace(/[\s._-]/g, "");
  const detail = upi ? text + " " + brand : text;
  for (const [k, rule] of Object.entries(extra))
    if (rule[2].test(detail)) return k;
  if (
    /^(?:apollohealth|apollopharm|medplus|pharmeasy|netmeds|1mg|tata1mg)/.test(
      brand,
    )
  )
    return "Healthcare";
  if (
    /^(?:bigbasket|bbdaily|zepto|blinkit|swiggyinstamart|jiomart|avenuesuper|dmart|eas(y|i)day|countrydelight)/.test(
      brand,
    )
  )
    return "Groceries";
  if (
    /^(?:rapido|nammayatri|redbus|makemytrip|indigoair|bharatpetro|hindustanpetro|indianoil|fastag|metrocard)/.test(
      brand,
    )
  )
    return "Transport";
  if (/^(?:netflix|hotstar|spotify|pvrinox|bookmyshow|sonyliv)/.test(brand))
    return "Entertainment";
  if (
    /^(?:myntra|meesho|ajio|nykaa|decathlon|croma|reliancedigital)/.test(brand)
  )
    return "Shopping";
  if (
    /^(?:freshmenu|eatsure|burgerking|pizzahut|starbucks|chai point|chaipoint|kfcindia)/.test(
      brand,
    )
  )
    return "Dining";
  if (
    /^(?:jiofiber|airtelbroadband|airtelrecharge|bescom|tangedco|tsspdcl|tatapower|jio prepaid|jioprepaid)/.test(
      brand,
    )
  )
    return "Bills";
  if (/^(swiggy|zomato|dominos|mcdonald)/i.test(shop)) return "Dining";
  if (
    /^(amazon|flipkart|myntra|instakart|life style|voi jeans|khazana jew|future life)/i.test(
      shop,
    )
  )
    return "Shopping";
  if (
    /^(d\s*mart|avenue supe|easy day|metro cash|bigbasket|blinkit|zepto)/i.test(
      shop,
    )
  )
    return "Groceries";
  if (
    /^(hpcl|bpcl|iocl|bharat petr|metrofuel|indian oil|uber|olacabs|irctc)/i.test(
      shop,
    )
  )
    return "Transport";
  if (
    /^(midland bak|spicy resta|palamuru gr|almond hous|meridian re)/i.test(shop)
  )
    return "Dining";
  if (/^(wonderla|bookmyshow)/i.test(shop)) return "Entertainment";
  if (
    (card && /^act$/i.test(text)) ||
    /^(bbps|electricity|recharge)\b/i.test(text)
  )
    return "Bills";
  if (
    upi &&
    /^(?:tea|lunch|breakfast|dinner|snacks?|tiffin|meals?|mess|biryani|juice|coffee|chai|supper)(?:[ .,-]|$)/i.test(
      text,
    )
  )
    return "Dining";
  if (
    upi &&
    /^(?:milk|eggs?|fruits?|veggies|vegetables?|curd|provisions?|grocery|groceries|kirana|rice bag)(?:[ .,-]|$)/i.test(
      text,
    )
  )
    return "Groceries";
  if (
    upi &&
    /^(?:cab|auto|bus|toll|taxi|metro|ride|rickshaw)(?:[ .,-]|$)/i.test(text)
  )
    return "Transport";
  return keys.find((k) => categories[k][2]?.test(text)) || "Needs review";
}

function groupPayments(list) {
  const groups = new Map();
  for (const r of list) {
    const id = upiKey(r.name) || merchantId(r.name);
    if (!id || r.amount >= 0) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  return groups;
}

// A pattern is only a classification cache key. Never use it to drop rows.
export function patternKey(r) {
  const name = r.name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(upi\/(?:dr\/|cr\/)?)\d+(?=\/)/, "$1#")
    .replace(
      /\b(utr|rrn|upi ref|txn id|transaction id)[:# -]+\d{8,24}\b/g,
      "$1 #",
    )
    .replace(/^(upi-.*@[^\s]+-)\d{8,22}$/, "$1#");
  return JSON.stringify([
    r.amount < 0,
    upiKey(r.name) || merchantId(r.name),
    name,
  ]);
}

function genericMemo(name) {
  const parts = name.toLowerCase().split("/");
  if (parts[0] !== "upi") return false;
  const memo = /^(dr|cr)$/.test(parts[1])
    ? parts
        .slice(3)
        .filter((s) => !s.includes("@"))
        .join(" ")
    : parts[2];
  return /^(?:upi|payment|pay|na|paid|upi payment|payment from (?:phonepe|ph|google pay|gpay)|sent using upi|)$/i.test(
    memo?.trim() ?? "",
  );
}

// Votes come from independent, directly classified payments. Earlier guesses,
// manual overrides without a rule and transfers cannot teach another payment.
function inferRepeats(list, history) {
  const votes = new Map();
  function identity(r, prior = false) {
    const id = upiKey(r.name);
    if (!id) return "";
    if (/^[\w.-]+@[a-z][\w.-]+$/i.test(id)) return id;
    // A truncated bank field can collide across accounts and statements.
    return prior ? "" : JSON.stringify([r.source || "", r.account || "", id]);
  }
  const candidates = list.filter(
    (r) => r.category === "Needs review" && r.amount < 0 && genericMemo(r.name),
  );
  const targets = new Set(candidates.map((r) => identity(r)).filter(Boolean));
  if (!targets.size) return;
  function observe(r, prior = false) {
    if (r.amount >= 0 || r.category === "Needs review" || r.inferred) return;
    const id = identity(r, prior);
    if (!targets.has(id)) return;
    if (!votes.has(id))
      votes.set(id, { categories: new Set(), refs: new Set() });
    const vote = votes.get(id);
    vote.categories.add(r.category);
    if (
      r.manual ||
      r.transfer ||
      excluded.has(r.category) ||
      incoming.includes(r.category) ||
      !keys.includes(r.category) ||
      r.category === "Other"
    )
      return;
    if (prior && classify(r) !== r.category) return;
    const ref = reference(r) || r.name.match(/^upi\/(?:dr\/)?(\d+)\//i)?.[1];
    if (ref) vote.refs.add(ref);
    else if (Number.isFinite(r.time)) vote.refs.add("day:" + r.time);
  }
  for (const r of history) observe(r, true);
  for (const r of list) observe(r);
  for (const r of candidates) {
    const vote = votes.get(identity(r));
    if (vote?.categories.size === 1 && vote.refs.size >= 2) {
      r.category = vote.categories.values().next().value;
      r.inferred =
        (upiKey(r.name).includes("@")
          ? "Repeat payee"
          : "Shortened ID in this statement") +
        " · " +
        vote.refs.size +
        " matching payments";
    }
  }
}

function categorize(list, mappings, matchBrands, history = []) {
  const patterns = new Map();
  for (const r of list) {
    const key = patternKey(r);
    if (!patterns.has(key)) patterns.set(key, []);
    patterns.get(key).push(r);
  }
  const representatives = Array.from(patterns.values(), (group) => group[0]);
  const brands = matchBrands(representatives);
  let i = 0;
  for (const group of patterns.values()) {
    const category = classify(group[0], mappings, brands[i++]);
    for (const r of group) {
      r.category = category;
      r.inferred = false;
    }
  }
  inferRepeats(list, history);
  let predict;
  for (const group of patterns.values()) {
    const r = group.find((row) => row.category === "Needs review");
    if (!r) continue;
    predict ??= train(
      new Map([...mappings].filter(([id]) => !id.startsWith("merchant: "))),
    );
    const match = predict(r.name);
    if (match && keys.includes(match.category) && match.category !== "Income") {
      for (const row of group) {
        if (row.category !== "Needs review") continue;
        row.category = match.category;
        row.inferred = match.personal
          ? "Similar saved UPI ID"
          : "Local merchant model";
      }
    }
  }
  return representatives.filter((r) => r.amount < 0).length;
}

export {
  categories,
  keys,
  incoming,
  outgoing,
  label,
  classify,
  categorize,
  groupPayments,
};
