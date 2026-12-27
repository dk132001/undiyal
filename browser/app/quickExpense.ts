// Only unambiguous single purchases. Other wording goes to assisted review.
const prices: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
};
const categories: Record<string, string> = {
  food: "Food",
  tea: "Food",
  chai: "Food",
  coffee: "Food",
  breakfast: "Dining",
  lunch: "Dining",
  dinner: "Dining",
  groceries: "Groceries",
  petrol: "Fuel",
  fuel: "Fuel",
  taxi: "Travel",
  bus: "Travel",
  rent: "Rent",
  milk: "Groceries",
  snacks: "Food",
};
export function quickExpense(
  text: string,
  date: string,
  source = "text",
): {
  item: string;
  originalNarration: string;
  category: string;
  paise: number;
  direction: string;
  source: string;
  date: string;
} | null {
  const s = text.trim().toLowerCase().replace(/[.!]$/, "").replace(/\s+/g, " ");
  const local = s
    .replace(/।$/, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406));
  const native =
    local.match(
      /^(?:(?:நான் |இன்று ){0,2})(தேநீருக்கு|டீக்கு|காபிக்கு|உணவுக்கு|மளிகைக்கு|பெட்ரோலுக்கு|வாடகைக்கு) ₹? ?([0-9]+(?:\.[0-9]{1,2})?|ஐம்பது|நூறு|இருபது)(?: ரூபாய்)? செலவு செய்தேன்$/u,
    ) ||
    local.match(
      /^(?:आज )?(?:मैंने )?(चाय|कॉफी|खाने|किराने|पेट्रोल|किराए) (?:पर|के लिए) ₹? ?([0-9]+(?:\.[0-9]{1,2})?|पचास|सौ|बीस)(?: रुपये| रुपए| रूपये)? खर्च (?:किए|किये|किया)$/u,
    );
  if (native) {
    const words: Record<string, number> = {
      ஐம்பது: 50,
      நூறு: 100,
      இருபது: 20,
      पचास: 50,
      सौ: 100,
      बीस: 20,
    };
    const items: Record<string, string> = {
      தேநீருக்கு: "tea",
      டீக்கு: "tea",
      காபிக்கு: "coffee",
      உணவுக்கு: "food",
      மளிகைக்கு: "groceries",
      பெட்ரோலுக்கு: "petrol",
      வாடகைக்கு: "rent",
      चाय: "tea",
      कॉफी: "coffee",
      खाने: "food",
      किराने: "groceries",
      पेट्रोल: "petrol",
      किराए: "rent",
    };
    return quickExpense(
      "spent " + (words[native[2]] ?? native[2]) + " on " + items[native[1]],
      date,
      source,
    );
  }
  const match = s.match(
    /^(?:i )?(?:spent|paid) (?:₹\s*|rs\.? )?([a-z]+(?:[- ][a-z]+)??|[0-9]+(?:\.[0-9]{1,2})?)(?: rupees?)? (?:on|for) ([a-z]+)(?: today)?$/,
  );
  if (!match || !Object.hasOwn(categories, match[2])) return null;
  const [, amount, item] = match;
  const [a, b] = amount.split(/[- ]/);
  if (
    b &&
    !(
      prices[a] >= 20 &&
      prices[a] % 10 === 0 &&
      prices[b] > 0 &&
      prices[b] < 10
    )
  )
    return null;
  const number = b ? prices[a] + prices[b] : (prices[a] ?? Number(a));
  if (!Number.isFinite(number) || number <= 0 || number > 9999999) return null;
  const label = item[0].toUpperCase() + item.slice(1);
  return {
    item: label,
    originalNarration: label,
    category: categories[item],
    paise: Math.round(number * 100),
    direction: "debit",
    source,
    date,
  };
}
export const voiceExamples = {
  en: "I spent fifty rupees on tea today.",
  ta: "இன்று தேநீருக்கு ஐம்பது ரூபாய் செலவு செய்தேன்.",
  hi: "आज मैंने चाय पर पचास रुपये खर्च किए।",
  te: "ఈ రోజు టీకి యాభై రూపాయలు ఖర్చు చేశాను.",
  kn: "ಇಂದು ಚಹಾಗೆ ಐವತ್ತು ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಿದೆ.",
  ml: "ഇന്ന് ചായയ്ക്ക് അമ്പത് രൂപ ചെലവഴിച്ചു.",
  bn: "আজ চায়ের জন্য পঞ্চাশ টাকা খরচ করেছি।",
  gu: "આજે ચા માટે પચાસ રૂપિયા ખર્ચ્યા.",
  mr: "आज चहासाठी पन्नास रुपये खर्च केले.",
  pa: "ਅੱਜ ਚਾਹ ਉੱਤੇ ਪੰਜਾਹ ਰੁਪਏ ਖਰਚ ਕੀਤੇ।",
  od: "ଆଜି ଚା ପାଇଁ ପଚାଶ ଟଙ୍କା ଖର୍ଚ୍ଚ କଲି।",
};
const groups: Record<string, string[]> = {
  Groceries: [
    "மளிகை",
    "maligai",
    "किराना",
    "కిరాణా",
    "ದಿನಸಿ",
    "പലചരക്ക്",
    "মুদি",
    "કરિયાણું",
    "किराणा",
    "ਕਰਿਆਨਾ",
    "କିରାଣା",
  ],
  Food: [
    "உணவு",
    "சாப்பாடு",
    "unavu",
    "खाना",
    "భోజనం",
    "ಊಟ",
    "ഭക്ഷണം",
    "খাবার",
    "ખોરાક",
    "जेवण",
    "ਖਾਣਾ",
    "ଖାଦ୍ୟ",
  ],
  Travel: [
    "பயணம்",
    "போக்குவரத்து",
    "payanam",
    "यात्रा",
    "ప్రయాణం",
    "ಪ್ರಯಾಣ",
    "യാത്ര",
    "ভ্রমণ",
    "મુસાફરી",
    "प्रवास",
    "ਯਾਤਰਾ",
    "ଯାତ୍ରା",
  ],
  Rent: [
    "வாடகை",
    "vadagai",
    "किराया",
    "అద్దె",
    "ಬಾಡಿಗೆ",
    "വാടക",
    "ভাড়া",
    "ભાડું",
    "भाडे",
    "ਕਿਰਾਇਆ",
    "ଭଡ଼ା",
  ],
  Fuel: [
    "பெட்ரோல்",
    "எரிபொருள்",
    "पेट्रोल",
    "పెట్రోల్",
    "ಪೆಟ್ರೋಲ್",
    "പെട്രോൾ",
    "পেট্রোল",
    "પેટ્રોલ",
    "ਪੈਟਰੋਲ",
    "ପେଟ୍ରୋଲ",
  ],
  Health: ["மருத்துவம்", "மருந்து"],
  Education: ["கல்வி"],
  Shopping: ["கடை"],
  Entertainment: ["பொழுதுபோக்கு"],
  Bills: ["மின்சாரம்"],
};
export function spokenCategory(text: string, categories: string[]) {
  const s = text
    .normalize()
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/u, "");
  const exact = categories.find((c) => c.toLowerCase() === s);
  if (exact) return exact;
  const terms = [
    ...Object.entries(groups).flatMap(([name, values]) =>
      values.map((v) => [v, name]),
    ),
    ...categories.map((c) => [c.toLowerCase(), c]),
  ];
  return (
    terms
      .sort((a, b) => b[0].length - a[0].length)
      .find(([v]) => v && (" " + s + " ").includes(" " + v + " "))?.[1] || text
  );
}
