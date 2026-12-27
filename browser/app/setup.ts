// First-run profile and salary-plan maths. Kept dependency-free so the pure
// functions can be tested directly with node --experimental-strip-types.

export type UiLang = "en" | "ta" | "hi" | "te" | "kn" | "ml";
export type TalkLang = UiLang | "bn" | "gu" | "mr" | "pa" | "od";
export type IncomeCycle = "daily" | "monthly";
export type AddMethod = "import" | "manual" | "tour";

export type Setup = {
  onboarded: boolean;
  language: UiLang;
  talkLang: TalkLang;
  incomeCycle: IncomeCycle;
  incomePaise: number;
  payDays: number;
  addMethod: AddMethod;
  tourDone: boolean;
};

export type SetupAccount = {
  name: string;
  hasOpening: boolean;
  openingPaise: number;
};

export const SPEND_PCT = 70;
export const SAVINGS_PCT = 20;
export const BUFFER_PCT = 10;

export const DEFAULT_SETUP: Setup = {
  onboarded: false,
  language: "en",
  talkLang: "en",
  incomeCycle: "daily",
  incomePaise: 0,
  payDays: 30,
  addMethod: "tour",
  tourDone: false,
};

const UI_LANG_CODES: UiLang[] = ["en", "ta", "hi", "te", "kn", "ml"];
const TALK_LANG_CODES: TalkLang[] = [
  "en",
  "ta",
  "hi",
  "te",
  "kn",
  "ml",
  "bn",
  "gu",
  "mr",
  "pa",
  "od",
];
const CYCLES: IncomeCycle[] = ["daily", "monthly"];
const METHODS: AddMethod[] = ["import", "manual", "tour"];

export function normalizeSetup(raw?: Partial<Setup> | null): Setup {
  const s = raw || {};
  const language = UI_LANG_CODES.includes(s.language as UiLang)
    ? (s.language as UiLang)
    : "en";
  const talkLang = TALK_LANG_CODES.includes(s.talkLang as TalkLang)
    ? (s.talkLang as TalkLang)
    : language;
  const payDays =
    Number.isInteger(s.payDays) && (s.payDays as number) >= 1 && (s.payDays as number) <= 31
      ? (s.payDays as number)
      : 30;
  return {
    onboarded: Boolean(s.onboarded),
    language,
    talkLang,
    incomeCycle: CYCLES.includes(s.incomeCycle as IncomeCycle)
      ? (s.incomeCycle as IncomeCycle)
      : "daily",
    incomePaise:
      typeof s.incomePaise === "number" && Number.isFinite(s.incomePaise) && s.incomePaise > 0
        ? Math.floor(s.incomePaise)
        : 0,
    payDays,
    addMethod: METHODS.includes(s.addMethod as AddMethod)
      ? (s.addMethod as AddMethod)
      : "tour",
    tourDone: Boolean(s.tourDone),
  };
}

export function monthlyIncomePaise(
  setup: Pick<Setup, "incomeCycle" | "incomePaise" | "payDays">,
): number {
  if (setup.incomeCycle === "monthly") return Math.max(0, Math.floor(setup.incomePaise));
  return Math.max(0, Math.floor(setup.incomePaise)) * Math.max(1, Math.floor(setup.payDays));
}

export function suggestedBudgetPaise(monthlyPaise: number): number {
  return Math.max(0, Math.round((monthlyPaise * SPEND_PCT) / 100));
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

export function dailyLimitPaise(monthlyBudgetPaise: number, ym: string): number {
  if (monthlyBudgetPaise <= 0) return 0;
  return Math.round(monthlyBudgetPaise / daysInMonth(ym));
}

export function dailyIncomePaise(
  setup: Pick<Setup, "incomeCycle" | "incomePaise" | "payDays">,
  ym: string,
): number {
  if (setup.incomeCycle === "daily") return Math.max(0, Math.floor(setup.incomePaise));
  const days =
    setup.payDays >= 1 && setup.payDays <= 31 ? setup.payDays : daysInMonth(ym);
  return Math.round(Math.max(0, setup.incomePaise) / days);
}

// planForToday expects only spending rows (no credits, no excluded transfers).
export function planForToday(
  spendRows: { date: string; paise: number }[],
  monthlyBudgetPaise: number,
  ym: string,
  todayISO: string,
): {
  dailyLimitPaise: number;
  spentTodayPaise: number;
  leftTodayPaise: number;
} {
  const limit = dailyLimitPaise(monthlyBudgetPaise, ym);
  const spent = todayISO.startsWith(ym)
    ? spendRows
        .filter((r) => r.date === todayISO)
        .reduce((n, r) => n + Math.max(0, r.paise), 0)
    : 0;
  return {
    dailyLimitPaise: limit,
    spentTodayPaise: spent,
    leftTodayPaise: limit - spent,
  };
}

export function rupeesToPaise(value: string): number {
  const raw=String(value).trim()
  if(!/^(?:\d{1,10}|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(raw))return 0
  const n=Number(raw.replace(/,/g,""))
  if(n>=1e10)return 0
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}
