// Character trigram nearest-neighbour model. Rebuild from the local rule
// store on import so deleted mappings don't survive in a separate model.
const examples = {
  Groceries:
    "kirana|supermarket|grocery|groceries|vegetables|vegetable shop|veggies|fruits|dairy|milk delivery|provisions|general stores|supermart|instamart|poultry|meat shop",
  Dining:
    "restaurant|restaurants|biryani|biriyani|tiffins|bakery|cafeteria|canteen|tea shop|coffee|dhaba|sweets|chicken roll|icecream|juice centre|kitchen|pizzeria|snacks|catering",
  Transport:
    "petroleum|petrol pump|filling station|diesel|railways|parking|toll plaza|bus ticket|cab fare|flight ticket|auto rickshaw",
  "Vehicle & parts":
    "automobiles|motors|spare parts|autoparts|automotive|garage|wheel balancing|car accessories|tyre shop|engine oil|car repair|carwash|car service|body cover|wheel alignment",
  Healthcare:
    "pharmacy|chemist|medicines|hospital|diagnostics|dental|medical|medicals|clinic|pathology|physiotherapy|opticals",
  Bills:
    "electricity|broadband|water bill|mobile recharge|mobile bill|apartment maintenance|gas cylinder|house rent|insurance premium|postpaid",
  Shopping:
    "footwear|textiles|clothing|apparel|garments|electronics|furniture|jewellery|jewellers|bookstore|stationery|boutique|superstore",
  Education: "tuition|school fees|college fees|coaching|university",
  Entertainment: "cinemas|multiplex|movie tickets|theatre|streaming",
  "Personal care": "saloon|salon|beauty parlour|haircut|hair salon|barber",
  Taxes: "property tax|income tax|gst payment",
};
const clean = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
const generic =
  /^(upi|payment|payments|paid|transfer|paytm|phonepe|googlepay|bharatpe|razorpay|merchant|payu|bank|online|cashfree|pay|gpay|transaction|purchase|money|debit|credit|india|services|private|limited|store|shop|traders|enterprises|trading|digital|solutions|industries|business)$/;
function grams(word) {
  const v = new Set();
  for (let i = 0; i < word.length - 2; i++) v.add(word.slice(i, i + 3));
  return v;
}
export function signals(name) {
  const parts = name.slice(0, 250).split("/");
  const upi = /^upi$/i.test(parts[0]);
  const memo = upi
    ? parts[2] || ""
    : /^(ips|vin|vps|iin)$/i.test(parts[0])
      ? parts[1] || ""
      : name.slice(0, 120);
  const handle = upi ? (parts[3] || "").split("@")[0] : "";
  const words = [...(memo.toLowerCase().match(/[a-z]{3,}/g) || [])]
    .filter((w) => !generic.test(w))
    .slice(0, 8);
  return {
    words,
    handle: generic.test(clean(handle)) ? "" : clean(handle).slice(0, 48),
  };
}
export function train(mappings) {
  const index = new Map();
  function add(label, category, personal) {
    const word = clean(label);
    if (word.length < (personal ? 8 : 5) || generic.test(word)) return;
    const vector = grams(word),
      entry = { category, personal, size: vector.size };
    for (const gram of vector) {
      if (!index.has(gram)) index.set(gram, []);
      index.get(gram).push(entry);
    }
  }
  for (const [cat, labels] of Object.entries(examples))
    for (const label of labels.split("|")) add(label, cat, false);
  for (const [id, cat] of mappings) {
    const stem = id.split("@")[0];
    if (!/\d/.test(stem)) add(stem, cat, true);
  }
  return (name) => {
    const { words, handle } = signals(name);
    const scores = new Map();
    for (const token of new Set([...words, words.join(""), handle])) {
      if (token.length < 5) continue;
      const vector = grams(token),
        overlap = new Map();
      for (const g of vector)
        for (const entry of index.get(g) || [])
          overlap.set(entry, (overlap.get(entry) || 0) + 1);
      for (const [entry, n] of overlap) {
        const score = n / Math.sqrt(vector.size * entry.size);
        if (entry.personal && (token !== handle || score < 0.88)) continue;
        if (score > (scores.get(entry.category)?.score || 0))
          scores.set(entry.category, {
            score,
            personal: entry.personal,
            category: entry.category,
          });
      }
    }
    const [best, next] = [...scores.values()].sort((a, b) => b.score - a.score);
    if (!best || best.score < 0.79 || best.score - (next?.score || 0) < 0.14)
      return null;
    return best;
  };
}
