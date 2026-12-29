"use client";
import {ShoppingBasket,TrainFront,Utensils,Coffee,House,Store,ArrowUpRight} from "lucide-react";
import {Pot} from "./Pot";
import { RowPage } from "./components/RowPage";
import {Payday,readPlan,type Plan} from "./components/Payday"
import {unpaidBefore,paise as planPaise} from "./afford"
import {MoneyLab} from "./components/MoneyLab"
import {personal} from "./vaultControl"
import {connected} from "./browser"
import {sessionFetch,memory} from "./browser";
import {SpendingReview} from "./components/SpendingReview";
import {SavingsReview} from "./components/SavingsReview";
import {SavingsCoach} from "./components/SavingsCoach";
import { MerchantReview } from "./components/MerchantReview";
import { iciciTitle, learnedAliases } from "./localHint";
import { classifyStatement } from "./kanakku";
import { StatementReview } from "./components/StatementReview";
import { useState, useEffect, useRef, useMemo } from "react";
import {
  Mic,
  ArrowRight,
  Square,
  Upload,
  Type,
  Trash2,
  ReceiptText,
  Check,
  AudioLines,
  Wallet,
  SlidersHorizontal,
  Lock,
  Pencil,
  Plus,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  LayoutGrid,
  BarChart3,
  List,
  X,
  CircleHelp,
  Compass,
} from "lucide-react";
import {quickExpense,spokenCategory,voiceExamples} from "./quickExpense"
import { TALK_LANG_LABELS, makeT, type TalkLang, type UiLang } from "./i18n";
import {
  DEFAULT_SETUP,
  monthlyIncomePaise,
  normalizeSetup,
  type Setup,
} from "./setup";
import {
  Onboarding,
  type OnboardingAction,
  type SetupPayload,
} from "./components/Onboarding";
import { QuickTour } from "./components/QuickTour";
import { HelpSheet } from "./components/HelpSheet";
import { HomeSummaryCard } from "./components/HomeSummaryCard";
import { ActionableInsightCard } from "./components/ActionableInsightCard";
import {
  summarizeLedger,
  meaningOf,
  meaningLabel,
  MONEY_MEANINGS,
} from "./finance";
import {
  wav,
  statementFile,
  findDuplicateCandidates,
  duplicateLookupKey,
  buildTotalsOnlyShare,
  parsePdfLines,
  type ExpenseRow,
  type AccountInfo,
  type StatementPayload,
} from "./input";
import {
  formatINR,
  type Row,
  type Batch,
  type ImportInfo,
  type CategoryRule,
  type BankAlert,
  type TallyResponse,
  type AiCategorizePreview,
  type InsightsData,
  type ToolTab,
  type FilterPeriod,
} from "./components/types";
import { InsightsCard } from "./components/InsightsCard";
import { ToolsDrawer } from "./components/ToolsDrawer";
import { TrendsPanel } from "./components/TrendsPanel";
import {
  VoiceCoach,
  type VoiceCoachHandle,
} from "./components/VoiceCoach";
import {
  DailyBurnChart,
  CategoryCapsCard,
  UpcomingBillsCard,
  type UpcomingBill,
} from "./components/BentoTelemetry";

const price = formatINR;
function merchantTitle(r: Row) {
  const iciciName=iciciTitle(r.originalNarration||r.item);
  if(iciciName)return iciciName;
  const raw = r.originalNarration || r.item;
  if (r.item !== raw) return r.item;
  const parts = raw.split("/").map(v => v.trim());
  const clean = (v = "") => v.split("@")[0]
    .replace(/\b(?:upi|ici)[a-z0-9]{12,}\b/gi, "")
    .replace(/[._-]+/g, " ").replace(/\d{5,}/g, "").trim();
  if (/^upi$/i.test(parts[0])) {
    const explicit = /^(dr|cr)$/i.test(parts[1]) ? parts[3] :
      /^\d+$/.test(parts[1]) ? parts[3] : parts[1];
    for (const value of [explicit, parts.find(t => t.includes("@")), r.payee]) {
      const name = clean(value);
      if (/[a-z]{3}/i.test(name) && !/^(upi|paytm|phonepe|payment|merchant|yesb|icic|hdfc|sbin|no remark)$/i.test(name)) return name;
    }
    return "UPI payment";
  }
  return clean(r.payee || parts[1] || parts[0]) || "Bank payment";
}
const sum = (rows: Row[]) => rows.reduce((n, r) => n + r.paise, 0);
const quickCats = ["Dining", "Groceries", "Travel", "Bills", "Shopping", "Other"];

type MerchantUndoState =
  | { kind: "draft"; label: string; previousDraft: Row[] }
  | { kind: "saved"; label: string };

class LockedError extends Error {
  constructor() {
    super("Ledger is locked.");
  }
}

async function api<T = Batch>(path: string, body?: BodyInit): Promise<T> {
  const res = await sessionFetch(path,body);
  if (res.status === 423) throw new LockedError();
  if (!res.ok)
    throw Error(
      res.status === 422
        ? await res.text()
        : "Private session request failed.",
    );
  return res.json();
}

function PayeeIcon({category}:{category:string}){
 const Icon=/grocer|shop/i.test(category)?ShoppingBasket:/travel|transport/i.test(category)?TrainFront:/food|dining/i.test(category)?Utensils:/rent|home/i.test(category)?House:/coffee|tea/i.test(category)?Coffee:Store;
 return <Icon size={20} strokeWidth={1.55} aria-hidden/>
}
function todayIST(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
}

function monthEnd(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym + "-31";
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, "0")}`;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export default function Home() {
  const [compactLedger, setCompactLedger] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setCompactLedger(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [rows, setRows] = useState<Row[]>([]);
  const [trash, setTrash] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<AccountInfo[]>([
    { id: "default", name: "Default Account" },
  ]);
  const [types,setTypes]=useState<Record<string,string>>({});
  const [budgets, setBudgets] = useState<Record<string, number>>({});
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [alerts, setAlerts] = useState<BankAlert[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [undoEditedSince, setUndoEditedSince] = useState(false);
  const [undoLabel, setUndoLabel] = useState("");

  // Theme, Text Size & Navigation
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [largeText, setLargeText] = useState(false);
  const [section, setSection] = useState<
    "overview" | "insights" | "transactions"
  >("overview");
  const [showTools, setShowTools] = useState(false);
  const [toolTab, setToolTab] = useState<ToolTab>("setup");
  const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP);
  const [booted, setBooted] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [tourOnFinish, setTourOnFinish] = useState<"import" | "manual" | null>(
    null,
  );
  const [showHelp, setShowHelp] = useState(false);
  const t = useMemo(() => makeT(setup.language), [setup.language]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickMode, setQuickMode] = useState<"manual" | "text" | "voice" | "import">("manual");
  const touchStartY = useRef<number | null>(null);

  // Quick Manual Entry
  const [mItem, setMItem] = useState("");
  const [mAmt, setMAmt] = useState("");
  const [mCat, setMCat] = useState("Dining");
  const [mDate, setMDate] = useState(todayIST());
  const manualAmtRef = useRef<HTMLInputElement | null>(null);

  // Draft & Import
  const [draft, setDraft] = useState<Row[]>([]);
  const [draftCredits, setDraftCredits] = useState<Row[]>([]);
  const [includeCredits, setIncludeCredits] = useState(true);
  const [keepDupIdx, setKeepDupIdx] = useState<Record<number, boolean>>({});
  const [text, setText] = useState("");
  const [entryAccountId, setEntryAccountId] = useState("default");
  const [dateOrder, setDateOrder] = useState<"DMY" | "MDY">("DMY");
  const [allowUnsigned, setAllowUnsigned] = useState(true);
  const [busy, wait] = useState(false);
  const [note, notify] = useState("");
  const [inbox,setInbox]=useState(false);
  const [compareOffset,setCompareOffset]=useState(1);
  const [merchantUndo, setMerchantUndo] = useState<MerchantUndoState | null>(null);
  const [error, fail] = useState("");
  const [recording, record] = useState(false);
  const [importInfo, setImportInfo] = useState<ImportInfo | null>(null);
  const [pendingPdf, setPendingPdf] = useState<{
    file: File;
    accountId: string;
    msg: string;
  } | null>(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [showPdfPass, setShowPdfPass] = useState(false);
  const [pendingSpreadsheet, setPendingSpreadsheet] = useState<{
    payload: StatementPayload;
    accountId: string;
  } | null>(null);
  const [scanReview, setScanReview] = useState<{
    fileName: string;
    text: string;
    ocrAvailable?: boolean;
  } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  // Filters & Month Switcher
  const currentMonth = todayIST().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [filterAccount, setFilterAccount] = useState("all");
  const [filterPeriod, setFilterPeriod] = useState<FilterPeriod>("month");
  const [filterFrom, setFilterFrom] = useState(currentMonth + "-01");
  const [filterTo, setFilterTo] = useState(monthEnd(currentMonth));
  const [filterCat, setFilterCat] = useState("all");
  const [filterSearch, setFilterSearch] = useState("");
  const [filterNeedsReview, setFilterNeedsReview] = useState(false);

  // Inline edit
  const [editingRow, setEditingRow] = useState<Row | null>(null);
  const [learnRuleOnEdit, setLearnRuleOnEdit] = useState(false);
  const [lastClassificationUndo, setLastClassificationUndo] = useState<{
    id: string;
    patch: { category: string; meaning?: string; needsReview?: boolean };
    label: string;
  } | null>(null);

  // Tools
  const [assistEnabled, setAssistEnabled] = useState(false);
  const [alertDraft, setAlertDraft] = useState<BankAlert | null>(null);
  const [tallyResult, setTallyResult] = useState<TallyResponse | null>(null);
  const [shareText, setShareText] = useState("");

  // Statement AI Consent Preview & Insights
  const [aiCatPreview, setAiCatPreview] = useState<AiCategorizePreview | null>(
    null,
  );
  const [aiCatChecked, setAiCatChecked] = useState<Record<string, boolean>>({});
  const [savedHints,setSavedHints]=useState(new Map<string,string>());
  const [draftHints,setDraftHints]=useState(new Map<string,string>());
  const [insightsData, setInsightsData] = useState<InsightsData | null>(null);
  const [insightBullets, setInsightBullets] = useState<string[]>([]);
  const [insightMode, setInsightMode] = useState<"offline" | "sarvam">(
    "offline",
  );
  const [insightConsent, setInsightConsent] = useState(false);
  const [insightLang, setInsightLang] = useState<"en" | "ta">("en");
  const [savingPct, setSavingPct] = useState(10);
  const voiceRef = useRef<VoiceCoachHandle | null>(null);
  const [voiceRequest, setVoiceRequest] = useState(0);
  const [voiceBusy, setVoiceBusy] = useState(false);

  const [plan,setPlan]=useState<Plan|null>(null)
  // Upcoming Recurring Bills (memory)
  const [bills, setBills] = useState<UpcomingBill[]>([]);

  // Security
  const [lockEnabled, setLockEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [unlockPass, setUnlockPass] = useState("");
  const [recoverMode, setRecoverMode] = useState(false);
  const [recoverKeyInput, setRecoverKeyInput] = useState("");
  const [newPassInput, setNewPassInput] = useState("");
  const [recoveryKeyShown, setRecoveryKeyShown] = useState("");

  // Load theme & bills from memory
  useEffect(() => {
    try {
      const savedTheme = memory.getItem("undiyal_theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
      if (memory.getItem("undiyal_text_scale") === "large") {
        setLargeText(true);
        document.documentElement.setAttribute("data-text", "large");
      }
      setPlan(readPlan())
      const savedBills = memory.getItem("undiyal_upcoming_bills");
      if (savedBills) {
        const parsed = JSON.parse(savedBills);
        if (Array.isArray(parsed)) setBills(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentMonth]);

  useEffect(() => {
    document.documentElement.lang = setup.language;
  }, [setup.language]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      memory.setItem("undiyal_theme", next);
    } catch {}
  }

  function toggleTextSize() {
    const next = !largeText;
    setLargeText(next);
    if (next) document.documentElement.setAttribute("data-text", "large");
    else document.documentElement.removeAttribute("data-text");
    try {
      memory.setItem("undiyal_text_scale", next ? "large" : "normal");
    } catch {}
  }

  function saveBills(next: UpcomingBill[]) {
    setBills(next);
    try {
      memory.setItem("undiyal_upcoming_bills", JSON.stringify(next));
    } catch {}
  }

  function addBill(title: string, paise: number, dueDate: string) {
    saveBills([
      ...bills,
      {
        id: "b_" + Date.now(),
        title,
        category: "Bills",
        paise,
        dueDate,
      },
    ]);
  }

  function markBillPaid(bill: UpcomingBill) {
    void work(async () => {
      const b = await api(
        "expenses",
        JSON.stringify({
          expenses: [
            {
              accountId: filterAccount === "all" ? "default" : filterAccount,
              item: bill.title,
              category: bill.category,
              date: todayIST(),
              paise: bill.paise,
              direction: "debit",
              source: "manual",
            },
          ],
        }),
      );
      applyBatch(b);
      saveBills(
        bills.map((x) => (x.id === bill.id ? { ...x, paid: true } : x)),
      );
      notify(`Marked "${bill.title}" paid and saved to ledger.`);
    });
  }

  // Cmd/Ctrl+K shortcut & Esc to close Quick-Add
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickAddOpen((v) => !v);
      } else if (e.key === "Escape" && quickAddOpen) {
        setQuickAddOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickAddOpen]);

  // A mobile "Talk" tap switches to Insights and starts the one-tap voice coach
  // once the hero is mounted with loaded insights.
  useEffect(() => {
    if (!voiceRequest || section !== "insights") return;
    if (!rows.length || locked || !insightsData) {
      if (locked || !rows.length) setVoiceRequest(0);
      return;
    }
    setVoiceRequest(0);
    voiceRef.current?.start();
  }, [voiceRequest, section, insightsData, rows.length, locked]);

  useEffect(() => {
    if (quickAddOpen && quickMode === "manual") {
      setTimeout(() => manualAmtRef.current?.focus(), 60);
    }
  }, [quickAddOpen, quickMode]);

  function applyBatch(b: Batch, opts?: { pickAccount?: boolean; keepMerchantUndo?: boolean }) {
    if (!opts?.keepMerchantUndo) setMerchantUndo(null);
    setRows(b.expenses || []);
    setTrash(b.trash || []);
    if (b.accounts) {
      const list=b.accounts.filter(a=>a.id!=="default"||a.hasOpening||b.expenses?.some(r=>!r.accountId||r.accountId==="default"));
      setAccounts(list);
      if (opts?.pickAccount) {
        setEntryAccountId(
          list.find((a) => a.id !== "default")?.id || "default",
        );
      } else {
        setEntryAccountId((prev) =>
          list.some((a) => a.id === prev)
            ? prev
            : list.find((a) => a.id !== "default")?.id || "default",
        );
      }
    }
    if ("setup" in b) setSetup(normalizeSetup(b.setup));
    else if(b.expenses?.length) setSetup({...DEFAULT_SETUP,onboarded:true});
    setTypes(b.categoryTypes || {});
    setBudgets(b.budgets || {});
    setRules(b.rules || []);
    setAlerts(b.alerts || []);
    setCanUndo(Boolean(b.canUndo));
    setUndoEditedSince(Boolean(b.undoEditedSince));
    setUndoLabel(b.undoLabel || "");
  }

  const [example,setExample]=useState(false)
  async function startExample(prefs?: { language: UiLang; talkLang: TalkLang }){
    const csv=["Date,Narration,Withdrawal Amt.,Deposit Amt.,Balance"]
    let balance=50000
    for(let i=1;i<=21;i++){
      const amount=60+5*i
      balance-=amount
      csv.push(String(i).padStart(2,"0")+"/12/2026,UPI/DR/"+(812200+i)+"/Corner Basket/YESB/cornerbasket@demo,"+amount+",,"+balance)
    }
    const batch=await api<Batch>("import?accountId=default&dateOrder=DMY&source=csv",csv.join("\n"))
    await classifyStatement(batch)
    if(batch.expenses?.length!==21)throw Error("Example statement unavailable")
    const language=prefs?.language ?? setup.language
    const talkLang=prefs?.talkLang ?? (prefs?.language ?? setup.talkLang)
    await api("setup",JSON.stringify({onboarded:true,tourDone:true,language,talkLang,addMethod:"import",incomeCycle:"monthly",incomePaise:2500000,payDays:30,applyBudget:true,budgetPaise:1750000}))
    const result=await api<Batch>("expenses",JSON.stringify({expenses:batch.expenses,isImport:true,importLabel:"Fictional statement"}))
    applyBatch(result)
    setSelectedMonth("2026-12");setFilterFrom("2026-12-01");setFilterTo("2026-12-31")
    setFilterAccount("all");setFilterPeriod("month");setFilterCat("all");setFilterSearch("");setFilterNeedsReview(false)
    setSection("overview");setExample(true)
  }
  async function refreshAll() {
    try {
      const sec = await api<{ lockEnabled: boolean; locked: boolean }>(
        "security/status",
      );
      setLockEnabled(sec.lockEnabled);
      setLocked(sec.locked);
      if (!sec.locked) {
        if(new URLSearchParams(location.search).get("try")==="1"&&!booted){await startExample()}else applyBatch(await api("expenses"));
      }
    } finally {
      setBooted(true);
    }
  }

  // First-run setup: income is a plan, never a ledger transaction. After the
  // wizard the quick tour opens once; its final CTA starts the chosen method.
  function pickStatement(){
    const input=document.createElement("input");
    input.type="file";
    input.accept=".csv,.pdf,.xlsx,.xls,.png,.jpg,.jpeg,.webp";
    input.multiple=true;
    const result=new Promise<File[]>((resolve)=>{
      input.onchange=()=>resolve(Array.from(input.files||[]));
      input.oncancel=()=>resolve([]);
    });
    input.click();
    return result;
  }
  async function completeSetup(payload: SetupPayload, action: OnboardingAction) {
    const picked=action==="import"?pickStatement():null;
    const b = await api<Batch>("setup", JSON.stringify(payload));
    applyBatch(b, { pickAccount: true });
    setSetup(normalizeSetup(b.setup || payload));
    if (action === "tour") {
      setTourOnFinish(payload.addMethod === "tour" ? null : payload.addMethod);
      setShowTour(true);
      return;
    }
    if (action === "import" || action === "manual") {
      setQuickMode(action);
      setQuickAddOpen(true);
      if(picked){const files=await picked;if(files.length)await work(()=>handleFiles(files))}
    }
  }

  async function handleTourClose(start: boolean) {
    setShowTour(false);
    const action = start ? tourOnFinish : null;
    setTourOnFinish(null);
    if (!setup.tourDone) {
      try {
        const b = await api<Batch>(
          "setup",
          JSON.stringify({ ...setup, onboarded: true, tourDone: true }),
        );
        applyBatch(b);
      } catch {
        // Non-blocking: the tour still closes if the local save fails.
      }
    }
    if (action === "import") {
      setQuickMode("import");
      setQuickAddOpen(true);
    } else if (action === "manual") {
      setQuickMode("manual");
      setQuickAddOpen(true);
    }
  }

  async function resetWorkspace() {
    const b = await api<Batch>(
      "workspace/reset",
      JSON.stringify({ confirm: true }),
    );
    applyBatch(b);
    setExample(false);setSetup(DEFAULT_SETUP);
    setEntryAccountId("default");
    setFilterAccount("all");
    setSelectedMonth(currentMonth);
    setFilterPeriod("month");
    setFilterFrom(currentMonth + "-01");
    setFilterTo(monthEnd(currentMonth));
    setFilterCat("all");
    setFilterSearch("");
    setFilterNeedsReview(false);
    setSection("overview");
    setDraft([]);
    setDraftCredits([]);
    setIncludeCredits(true);
    setKeepDupIdx({});
    setImportInfo(null);
    setPendingSpreadsheet(null);
    setPendingPdf(null);
    setText("");
    setQuickAddOpen(false);
    setShowTour(false);
    setTourOnFinish(null);
    setShowHelp(false);
    setEditingRow(null);
    setLastClassificationUndo(null);
    setMerchantUndo(null);
    setTallyResult(null);
    setAlertDraft(null);
    setShareText("");
    setSavedHints(new Map());setDraftHints(new Map());
    setAiCatPreview(null);
    setRecoveryKeyShown("");
    setBills([]);
    setPlan(null);memory.removeItem("undiyal_payday");
    try {
      memory.removeItem("undiyal_upcoming_bills");
    } catch {}
    setShowTools(false);
    setToolTab("setup");
  }

  useEffect(() => {
    let active = true;
    refreshAll().catch((e) => {
      if (!active) return;
      if (e instanceof LockedError) setLocked(true);
      else fail(e.message);
    });
    return () => {
      active = false;
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        r.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (locked) return;
    const q = new URLSearchParams({
      accountId: filterAccount,
      from: filterFrom,
      to: filterTo,
      lang: insightLang,
    }).toString();
    let active = true;
    setInsightsData(null);
    api<{ insights: InsightsData; bullets: string[] }>(`insights?${q}`)
      .then((res) => {
        if (!active) return;
        setInsightsData(res.insights);
        setInsightBullets(res.bullets || []);
        setInsightMode("offline");
      })
      .catch(() => {});
    return () => {active = false};
  }, [rows, filterAccount, filterFrom, filterTo, locked]);

  async function work(fn: () => Promise<void>) {
    wait(true);
    fail("");
    notify("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof LockedError) setLocked(true);
      else fail(e instanceof Error ? e.message : "Please retry.");
    } finally {
      wait(false);
    }
  }

  function stepMonth(delta: number) {
    const next = shiftMonth(selectedMonth, delta);
    setSelectedMonth(next);
    setFilterPeriod("month");
    setFilterFrom(next + "-01");
    setFilterTo(monthEnd(next));
  }

  function preview(
    b: Batch,
    pdfMeta?: { isPdf: boolean; omitted: number; omittedRows: string[] },
    append = false,
    forceImport = false,
  ) {
    const withAcct = (b.expenses || []).map((r) => ({
      ...r,
      accountId: r.accountId || entryAccountId,
      direction: r.direction || "debit",
    }));
    const credsWithAcct = (b.credits || []).map((r) => ({
      ...r,
      accountId: r.accountId || entryAccountId,
      direction: "credit",
    }));
    setDraftHints(new Map());
    setMerchantUndo((u) => (u?.kind === "draft" ? null : u));
    setDraft((old) => (append ? [...old, ...withAcct] : withAcct));
    setDraftCredits((old) =>
      append ? [...old, ...credsWithAcct] : credsWithAcct,
    );
    setKeepDupIdx({});
    if (forceImport || quickMode === "import" || pdfMeta) {
      const skipped = Math.max(0, (b.skipped || 0) - credsWithAcct.length);
      const omitted = pdfMeta?.omitted || 0;
      setImportInfo({
        skipped,
        skippedRows: b.skippedRows || [],
        omitted,
        omittedRows: pdfMeta?.omittedRows || [],
        warnings: b.warnings || [],
        ambiguousDates: b.ambiguousDates,
        balanceCheck: b.balanceCheck,
        sheets: b.sheets,
        selectedSheet: b.selectedSheet,
        hiddenSheets: b.hiddenSheets,
      });
      notify(
        b.transcript ||
          `Review ${withAcct.length} debit${withAcct.length === 1 ? "" : "s"}` +
            (credsWithAcct.length
              ? ` and ${credsWithAcct.length} credit${credsWithAcct.length === 1 ? "" : "s"}`
              : "") +
            `. ${skipped} skipped` +
            (pdfMeta?.isPdf ? `; ${omitted} PDF row(s) omitted.` : "."),
      );
    } else {
      setImportInfo(null);
      notify(b.transcript || "");
    }
  }

  async function processOneFile(
    file: File,
    password?: string,
    sheetName?: string,
    append = false,
    forceImport = false,
  ) {
    const payload = await statementFile(file, { password, allowUnsigned });
    const q = new URLSearchParams({
      accountId: entryAccountId,
      dateOrder,
      allowUnsigned: allowUnsigned ? "1" : "0",
      ...(payload.openingPaise !== undefined ? {openingPaise:String(payload.openingPaise),closingPaise:String(payload.closingPaise)} : {}),
      source: payload.isPdf ? "pdf" : "csv",
    }).toString();

    if (payload.kind === "spreadsheet") {
      setPendingSpreadsheet({ payload, accountId: entryAccountId });
      const b = await api<Batch>(
        "import/spreadsheet",
        JSON.stringify({
          fileName: payload.fileName,
          dataBase64: payload.dataBase64,
          sheetName: sheetName || "",
          accountId: entryAccountId,
          dateOrder,
          allowUnsigned,
        }),
      );
      preview(b, undefined, append, forceImport);
      return;
    }
    if (payload.kind === "scan") {
      if (payload.dataBase64) {
        const res = await api<{
          ocrAvailable: boolean;
          text: string;
          message?: string;
        }>("import/ocr", JSON.stringify({ dataBase64: payload.dataBase64 }));
        setScanReview({
          fileName: payload.fileName,
          text: res.text || "",
          ocrAvailable: res.ocrAvailable,
        });
        notify(
          res.message || "Review OCR text and parse lines before importing.",
        );
      } else {
        setScanReview({
          fileName: payload.fileName,
          text: "",
          ocrAvailable: false,
        });
        notify(
          "Scanned PDF has no selectable text; paste or enter lines to parse.",
        );
      }
      return;
    }
    const b = await api<Batch>(`import?${q}`, payload.body);
    try { await classifyStatement(b); } catch { throw Error("Merchant analysis failed. Reload Undiyal and try again."); }
    preview(b, payload, append, forceImport);
  }

  async function handleFiles(files: FileList | File[]) {
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        await processOneFile(f, undefined, undefined, i > 0, true);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (
          msg === "PDF_PASSWORD_REQUIRED" ||
          msg === "INCORRECT_PDF_PASSWORD"
        ) {
          setPendingPdf({
            file: f,
            accountId: entryAccountId,
            msg:
              msg === "INCORRECT_PDF_PASSWORD"
                ? "Incorrect PDF password. Try again (password is never stored)."
                : `Unlock this PDF on your device. Password is never saved.`,
          });
          return;
        }
        throw e;
      }
    }
  }

  const [exampleLang,setExampleLang]=useState<TalkLang|null>(null)
  function aiReady(){
    if(connected())return true
    window.dispatchEvent(new Event("undiyal-connect"))
    return false
  }
  async function parseEntry(input:string,voice=false){
    const local=quickExpense(input,todayIST(),voice?"voice":"text")
    if(local){preview({expenses:[local],transcript:input});return}
    if(!aiReady())return
    try{
      const result=await api<Batch>("text",JSON.stringify({text:input}))
      if(!result.expenses?.length)throw Error("No expenses")
      preview(voice?{...result,transcript:input,expenses:result.expenses.map(r=>({...r,source:"voice"}))}:result)
    }catch(error){
      if(error instanceof LockedError)throw error
      setText(input);setQuickMode("text")
      if(error instanceof Error && /429|limit reached/i.test(error.message))throw Error("AI limit reached. Your words are still here. Use Quick Add to enter the amount manually.")
      throw Error("Your words are still here. Check the amount and item, then preview again or use Quick Add.")
    }
  }
  async function startVoice(onCategory?: (c:string)=>void,inline=false,question=false,onError?:(message:string)=>void,dictate=false,voiceLang:TalkLang|""="") {
    if(!aiReady()){onError?.("Enable AI, then tap the microphone again.");return}
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      recorder.current = r;
      r.ondataavailable = (e) => parts.push(e.data);
      const timer = setTimeout(() => {
        if (r.state === "recording") r.stop();
      }, 25000);
      r.onstop = () => {
        clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        record(false);
        recorder.current = null;
        if(dictate && !connected())return;
        if(dictate){void work(async()=>{const d=await api<{text:string;degraded:boolean}>("dictate",await wav(new Blob(parts,{type:r.mimeType})));if(!connected())return;setText(old=>[old,d.text].filter(Boolean).join(" "));notify(d.degraded?"Raw transcript only. Review before preview.":"Review the dictated text before preview.")});return}
        if(onCategory){
          void work(async()=>{
            try {
              const result=await api<Batch>(voiceLang?"category-voice?language="+voiceLang:"category-voice",await wav(new Blob(parts,{type:r.mimeType})));
              const spoken=(result.transcript||"").replace(/[.!?]+$/,"").trim();
              if(!spoken)throw Error("No category heard. Please try again.");
              if(question){onCategory(spoken);return}
              const proposed=spokenCategory(spoken,Array.from(allCategories));
              const category=inline?proposed:window.prompt("Confirm the category. Save to remember it for this account.",proposed)?.trim();
              if(category)onCategory(category);
            } catch (e) {
              onError?.(e instanceof Error ? e.message : "Could not understand the recording. Please try again.");
              throw e;
            }
          });
          return;
        }
        void work(async()=>{
          const heard=await api<Batch>("category-voice",await wav(new Blob(parts,{type:r.mimeType})))
          const transcript=heard.transcript?.trim()
          if(!transcript)throw Error("No speech detected. Try again closer to the microphone.")
          if(connected())await parseEntry(transcript,true)
        });
      };
      r.start();
      record(true);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }

  useEffect(() => {setAiCatPreview(null);}, [draft, rows]);

  async function openAiCategorizePreview(target: "draft" | "saved") {
    const sourceRows = target === "draft" ? draft : rows;
    const items = sourceRows.map((r, i) => ({
      tempId: target === "draft" ? String(i) : r.id || String(i),
      item: r.item,
      originalNarration: r.originalNarration || r.item,
      payee: r.payee || "",
      category: r.category,
      direction: r.direction || "debit",
      needsReview: Boolean(r.needsReview),
    })).filter(r=>r.category==="Other");
    const res = await api<{
      candidates: AiCategorizePreview["candidates"];
      skippedUnsafeCount: number;
      cappedCount: number;
    }>("ai/categorize/preview", JSON.stringify({ items }));
    const checked: Record<string, boolean> = {};
    res.candidates = res.candidates.filter(c=>!c.hint.startsWith("unknown ")); res.candidates.forEach((c) => {
      checked[c.hintId] = false;
    });
    setAiCatChecked(checked);
    setAiCatPreview({
      target,
      candidates: res.candidates,
      skippedUnsafeCount: res.skippedUnsafeCount,
      cappedCount: res.cappedCount,
    });
  }

  async function sendAiCategorize() {
    if (!aiCatPreview) return;
    const selected = aiCatPreview.candidates.filter(
      (c) => aiCatChecked[c.hintId],
    );
    const res = await api<{
      suggestions: {
        hintId: string;
        category: string;
        needsReview: boolean;
      }[];
      offline?: boolean;
      warning?: string;
    }>(
      "ai/categorize",
      JSON.stringify({
        consent: true,
        candidates: selected.map((c) => ({ hintId: c.hintId, hint: c.hint })),
      }),
    );
    if (res.offline || !res.suggestions?.length) { setAiCatPreview(null); notify(res.warning || "No reliable suggestions. Review categories manually."); return; }
    const sugMap = new Map(res.suggestions.map((s) => [s.hintId, s]));
    const saved=aiCatPreview.target==="saved";
    const proposals=new Map<string,Set<string>>();
    (saved?rows:draft).forEach((r,i)=>{
      if(!r.merchantKey||r.learnCategory||r.category!=="Other")return;
      const hint=selected.find(c=>c.tempIds.includes(saved?r.id||String(i):String(i)));
      const suggestion=hint&&sugMap.get(hint.hintId);
      if(!suggestion || suggestion.category==="Other" || hint?.hint.startsWith("unknown "))return;
      const values=proposals.get(r.merchantKey)||new Set<string>();
      values.add(suggestion.category);proposals.set(r.merchantKey,values);
    });
    const hints=new Map<string,string>();
    proposals.forEach((v,k)=>{if(v.size===1)hints.set(k,[...v][0])});
    (saved?setSavedHints:setDraftHints)(hints);
    setAiCatPreview(null);
    notify(hints.size+" AI merchant suggestions ready. Select a category to confirm it.");
    requestAnimationFrame(()=>{const panel=document.querySelectorAll<HTMLDetailsElement>(".merchantHub");
      const target=saved?panel[0]:panel[panel.length-1];if(target){target.open=true;target.scrollIntoView({block:"nearest"})}});
  }

  const ledgerTotals = useMemo(
    () => summarizeLedger(rows, accounts, filterAccount, filterFrom, filterTo),
    [rows, accounts, filterAccount, filterFrom, filterTo],
  );
  const summary = ledgerTotals.summary;
  const categoryTotals: [string, number][] = ledgerTotals.categories;
  const monthlyTotals: [string, number][] = ledgerTotals.monthly;

  // Transactions the ledger summary could not resolve yet (uncertain refunds,
  // unmatched card settlements, unmatched transfers). Surfaced so they can be
  // inspected and classified in the transaction list.
  const reviewIds = useMemo(
    () =>
      new Set<string>([
        ...(summary.uncertainRefundIds || []),
        ...(summary.unmatchedSettlementIds || []),
        ...(summary.unmatchedTransferIds || []),
      ]),
    [summary],
  );

  // Reuse the distinct months across tab changes, including account switches.
  const monthIndex = useMemo(() => {
    const all = new Set<string>();
    const byAccount = new Map<string, Set<string>>();
    for (const r of rows) {
      const month = r.date.slice(0, 7);
      all.add(month);
      const id = r.accountId || "default";
      if (!byAccount.has(id)) byAccount.set(id, new Set());
      byAccount.get(id)!.add(month);
    }
    return {all, byAccount, options: [...all]};
  }, [rows]);
  const recentPayments = useMemo(() => {
    const latest: Row[] = [];
    for(const row of rows){
      if((filterAccount!=="all" && (row.accountId||"default")!==filterAccount) ||
        (filterFrom && row.date<filterFrom) || (filterTo && row.date>filterTo)) continue;
      if(latest.length===4 && latest[3].date>=row.date) continue;
      latest.push(row);
      latest.sort((a,b)=>b.date.localeCompare(a.date));
      if(latest.length>4) latest.pop();
    }
    return latest;
  },[rows,filterFrom,filterTo,filterAccount]);
  const filteredRows = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (
        filterAccount !== "all" &&
        (r.accountId || "default") !== filterAccount
      )
        return false;
      if (filterFrom && r.date < filterFrom) return false;
      if (filterTo && r.date > filterTo) return false;
      if (filterCat !== "all" && r.category !== filterCat) return false;
      if (filterNeedsReview && !r.needsReview && !(r.id && reviewIds.has(r.id)))
        return false;
      if (q) {
        const hay = `${r.item} ${r.originalNarration || ""} ${r.category} ${r.reference || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    rows,
    filterAccount,
    filterFrom,
    filterTo,
    filterCat,
    filterSearch,
    filterNeedsReview,
    reviewIds,
  ]);

  const allCategories = useMemo(() => {
    const s = new Set<string>([
      "Dining",
      "Food",
      "Groceries",
      "Travel",
      "Fuel",
      "Bills",
      "Health",
      "Shopping",
      "Entertainment",
      "Investments",
      "Cash",
      "Other",
      "Self transfer",
      "Credit Bill",
      "Currency exchange",
      "Income",
      "Refund",
    ]);
    Object.keys(types).forEach(k=>s.add(k));
    rows.forEach((r) => s.add(r.category));
    return [...s];
  }, [rows,types]);

  const { reviewCount, reviewPaymentCount, ruleLabels } = useMemo(() => {
    const pending = new Set<string>();
    const labels = new Map<Row["merchantKey"], string>();
    let payments = 0;
    // The last occurrence supplies the rule label, as in the original Map.
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      if (!labels.has(r.merchantKey)) labels.set(r.merchantKey, merchantTitle(r));
      if (r.direction !== "credit" && (r.needsReview || r.category === "Other") && r.merchantKey) {
        pending.add(r.merchantKey);
        payments++;
      }
    }
    return { reviewCount: pending.size, reviewPaymentCount: payments, ruleLabels: labels };
  }, [rows]);
  const sorted = useMemo(
    () => {
      if (section !== "transactions") return [];
      // Sort distinct posting dates only. Preserve bank order within a day.
      const days = new Map<string, Row[]>();
      for (const row of filteredRows) {
        const day = days.get(row.date);
        if (day) day.push(row);
        else days.set(row.date, [row]);
      }
      return [...days.keys()].sort((a,b)=>b.localeCompare(a)).flatMap(date=>days.get(date)!);
    },
    [filteredRows,section],
  );

  const combinedDraft = useMemo(
    () => [...draft, ...(includeCredits ? draftCredits : [])],
    [draft, draftCredits, includeCredits],
  );

  const dupCandidates = useMemo(
    () => findDuplicateCandidates(rows, combinedDraft),
    [rows, combinedDraft],
  );
  const {flaggedDupIndices, matchedSaved, allSaved, reviewDraft} = useMemo(() => {
    const flaggedDupIndices = dupCandidates
      .map((c, i) => (c.isDuplicate && !keepDupIdx[i] ? i : -1))
      .filter((i) => i >= 0);

    const duplicateSet=new Set(flaggedDupIndices);
    // Match by reference when supplied by the draft, otherwise by narration.
    const flaggedKeys = new Set<string>();
    for (const i of flaggedDupIndices) {
      if (i < draft.length) flaggedKeys.add(duplicateLookupKey(draft[i]));
    }
    const matchedSaved = !flaggedKeys.size ? [] : rows.filter(r =>
      r.id && r.direction !== "credit" &&
      (flaggedKeys.has(duplicateLookupKey(r)) || flaggedKeys.has(duplicateLookupKey(r, true)))
    );
    const allSaved=combinedDraft.length>0 && flaggedDupIndices.length===combinedDraft.length && dupCandidates.every(c=>c.reason.startsWith("Matches saved"));
    const reviewDraft = duplicateSet.size ? draft.filter((_,i)=>!duplicateSet.has(i)) : draft;
    return {flaggedDupIndices, matchedSaved, allSaved, reviewDraft};
  }, [draft, rows, combinedDraft, dupCandidates, keepDupIdx]);
  const accountNameForReview = useMemo(() => {
    const names = new Map(accounts.map(a=>[a.id,a.name]));
    return (r:Row)=>names.get(r.accountId||"default")||"Default account";
  },[accounts]);
  const learned=useMemo(()=>learnedAliases(rows,rules,merchantTitle),[rows,rules]);
  function merchantPanel(items:Row[],saved:boolean,focused=false){
    return <MerchantReview inbox={focused} learned={learned} persistent={personal()} example={example} rows={items} saved={saved} busy={busy} recording={recording} title={merchantTitle}
    language={setup.talkLang} suggestions={saved?savedHints:draftHints}
    create={async(name,kind)=>{
      const b=await api<Batch>("category-types",JSON.stringify({name,kind}));
      const next=b.categoryTypes||{};
      setTypes(next);
      return Object.keys(next).find(c=>c.toLowerCase()===name.toLowerCase())||name;
    }}
    categories={allCategories} accountName={accountNameForReview}
    speak={(accept,hint,onError)=>recording?recorder.current?.stop():work(async()=>{try{await startVoice(accept,true,false,onError,false,hint)}catch(e){onError?.("Microphone unavailable. Check permissions or choose a category.");throw e}})}
    apply={(changes,done)=>{
      setAiCatPreview(null);
      if(!saved){
        const previousDraft = draft;
        const updated=new Map(changes.flatMap(c=>c.items.map(r=>[r,c.category] as const)));
        setDraft(old=>old.map(r=>updated.has(r)?{...r,category:updated.get(r)!,needsReview:false,learnCategory:true}:r));
        done();
        const rowCount = changes.reduce((n,c)=>n+c.items.length,0);
        const label = `Applied categories to ${rowCount} draft payment${rowCount===1?"":"s"}`;
        notify(label + " in this tab.");
        setMerchantUndo({ kind: "draft", label, previousDraft });
        return;
      }
      void work(async()=>{
        const groupCount = changes.length;
        const rowCount = changes.reduce((n,c)=>n+c.items.length,0);
        const selections=changes.map(({items,category})=>({key:items[0].merchantKey,ids:items.map(r=>r.id),category}));
        const b=await api<Batch>("merchant-category",JSON.stringify({selections}));
        applyBatch(b, { keepMerchantUndo: true });
        done();
        const label = `${groupCount} merchant group${groupCount===1?"":"s"} · ${rowCount} payment${rowCount===1?"":"s"}`;
        if(personal()){
          notify(`Saved ${groupCount} merchant rule${groupCount===1?"":"s"} for ${rowCount} payment${rowCount===1?"":"s"}. Future matching imports on this device use it.`);
        }else{
          notify(`Applied ${groupCount} merchant group${groupCount===1?"":"s"} to ${rowCount} payment${rowCount===1?"":"s"} for this tab. Reload clears it.`);
        }
        setMerchantUndo({ kind: "saved", label });
      })
    }}/>;
  }
  function handleMerchantUndo(){
    if(!merchantUndo) return;
    if(merchantUndo.kind === "draft"){
      setDraft(merchantUndo.previousDraft);
      setMerchantUndo(null);
      notify("Draft merchant categories restored.");
      return;
    }
    void work(async()=>{
      const b=await api<Batch>("merchant-category/undo", JSON.stringify({}));
      applyBatch(b);
      notify("Merchant categories undone.");
    });
  }
  function finishDuplicateReview(){
    setDraft([]);setDraftCredits([]);setAiCatPreview(null);setImportInfo(null);setKeepDupIdx({});setQuickAddOpen(false);
    setMerchantUndo(u=>u?.kind==="draft"?null:u);
  }
  const overallBudget = budgets["overall"] || 0;
  const dailyLimitPaise = Math.round(overallBudget / Number(monthEnd(selectedMonth).slice(-2)));
  const todayISO = todayIST();
  const spentTodayPaise = Math.max(0, ledgerTotals.daily[todayISO] || 0);
  const compareMonth=shiftMonth(selectedMonth,-compareOffset)
  const monthScope=filterFrom===selectedMonth+"-01" && filterTo===monthEnd(selectedMonth)
  const previous=useMemo(()=>{
    if(section!=="insights"||!monthScope||!(filterAccount==="all"?monthIndex.all:monthIndex.byAccount.get(filterAccount))?.has(compareMonth))return null
    return summarizeLedger(rows,accounts,filterAccount,compareMonth+"-01",monthEnd(compareMonth))
  },[rows,accounts,section,monthScope,filterAccount,compareMonth,monthIndex])
  const previousCategories=useMemo(()=>new Map(previous?.categories),[previous])
  const chartRows=useMemo(()=>section==="insights"?categoryTotals.slice().sort((a,b)=>b[1]-a[1]).slice(0,5):[],[categoryTotals,section])
  const ceiling=Math.max(1,...chartRows.flatMap(([c,v])=>[v,previousCategories.get(c)||0]))
  const delta=summary.netSpendPaise-(previous?.summary.netSpendPaise||0)
  const inboxLabel={en:"Merchant inbox",ta:"வணிகர்கள்",hi:"व्यापारी",te:"వ్యాపారులు",kn:"ವ್ಯಾಪಾರಿಗಳು",ml:"വ്യാപാരികൾ"}[setup.language]
  const readingInbox=inbox && reviewCount>0
  useEffect(()=>{if(!reviewCount)setInbox(false)},[reviewCount])
  useEffect(()=>{setInbox(false)},[section,selectedMonth,filterAccount])
  useEffect(()=>{
    if(!readingInbox)return
    const hub=document.querySelector<HTMLDetailsElement>("main.bento-main > .merchantHub")
    if(hub){hub.open=true;document.querySelector<HTMLElement>(".folio h1")?.focus({preventScroll:true});window.scrollTo(0,0)}
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setInbox(false)}
    window.addEventListener("keydown",escape)
    return ()=>window.removeEventListener("keydown",escape)
  },[readingInbox])
  const acctName = (id?: string) =>
    accounts.find((a) => a.id === (id || "default"))?.name || "Default Account";

  if (!booted) {
    return (
      <main className="bento-main" style={{ maxWidth: 420, marginTop: 48 }}>
        <div className="bento-card stack" role="status">
          <div className="bento-brand">
            <span className="bento-brand-mark">
              <Pot/>
            </span>
            Undiyal
          </div>
          <p style={{ color: "var(--ink-secondary)" }}>{t("common.loading")}</p>
        </div>
      </main>
    );
  }

  if (locked) {
    return (
      <main className="bento-main" style={{ maxWidth: 420, marginTop: 48 }}>
        <div className="bento-card stack">
          <div className="bento-brand">
            <span className="bento-brand-mark">
              <Pot/>
            </span>
            Undiyal · Locked
          </div>
          {!recoverMode ? (
            <>
              <input
                type="password"
                placeholder="Enter passphrase"
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
              />
              <button
                disabled={busy || !unlockPass}
                onClick={() =>
                  work(async () => {
                    await api(
                      "security/unlock",
                      JSON.stringify({ passphrase: unlockPass }),
                    );
                    setUnlockPass("");
                    setLocked(false);
                    applyBatch(await api("expenses"));
                  })
                }
              >
                <Lock size={14} /> Unlock
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setRecoverMode(true)}
              >
                Use recovery key
              </button>
            </>
          ) : (
            <>
              <input
                placeholder="Recovery key"
                value={recoverKeyInput}
                onChange={(e) => setRecoverKeyInput(e.target.value)}
              />
              <input
                type="password"
                placeholder="New passphrase (min 6 chars)"
                value={newPassInput}
                onChange={(e) => setNewPassInput(e.target.value)}
              />
              <button
                disabled={busy || !recoverKeyInput || newPassInput.length < 6}
                onClick={() =>
                  work(async () => {
                    await api(
                      "security/recover",
                      JSON.stringify({
                        recoveryKey: recoverKeyInput,
                        newPassphrase: newPassInput,
                      }),
                    );
                    setRecoverKeyInput("");
                    setNewPassInput("");
                    setRecoverMode(false);
                    setLocked(false);
                    applyBatch(await api("expenses"));
                  })
                }
              >
                Recover & Unlock
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setRecoverMode(false)}
              >
                Back
              </button>
            </>
          )}
          {error ? <p style={{ color: "var(--accent-coral)" }}>{error}</p> : null}
        </div>
      </main>
    );
  }

  if (!setup.onboarded) {
    return (
      <Onboarding
        initial={setup}
        onComplete={completeSetup}
        onExample={startExample}
      />
    );
  }

  return (
    <>
      <header className="bento-header" data-ledger={rows.length>0}>
        <div className="bento-header-inner">
          <div className="bento-brand">
            <span className="bento-brand-mark">
              <Pot/>
            </span>
            Undiyal
          </div>

          {rows.length > 0 ? (
            <nav
              className="section-tabs desktop-only"
              aria-label={t("nav.sections")}
            >
              {(
                [
                  ["overview", t("nav.overview")],
                  ["insights", t("nav.insights")],
                  ["transactions", t("nav.transactions")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="section-tab"
                  aria-pressed={section === key}
                  onClick={() => {setInbox(false);setSection(key)}}
                >
                  {key==="overview"?<LayoutGrid size={18}/>:key==="transactions"?<List size={18}/>:<BarChart3 size={18}/>} {label}
                </button>
              ))}
              <button
                type="button"
                className="section-tab"
                onClick={() => {setToolTab("budgets");setShowTools(true)}}
              ><Wallet size={18}/>{t("ui.budgets")}</button>
              <button type="button" className="section-tab" onClick={()=>{setInbox(false);setSection("insights");requestAnimationFrame(()=>document.querySelector(".voiceCoach")?.scrollIntoView({block:"center"}))}}><Mic size={18}/>{t("nav.talk")}</button>
              <button type="button" className="section-tab" aria-expanded={showTools}
                onClick={() => setShowTools(true)}
              >
                <SlidersHorizontal size={14} /> {t("nav.tools")}
              </button>
            </nav>
          ) : null}

          <div className="bento-controls">
            {rows.length > 0 ? (
              <div
                className="month-switcher"
                aria-label={t("nav.sections")}
              >
                <button
                  type="button"
                  className="btn-ghost btn-icon"
                  aria-label={t("nav.prevMonth")}
                  onClick={() => stepMonth(-1)}
                >
                  <ChevronLeft size={15} />
                </button>
                <span>{formatMonthLabel(selectedMonth)}</span>
                <button
                  type="button"
                  className="btn-ghost btn-icon"
                  aria-label={t("nav.nextMonth")}
                  onClick={() => stepMonth(1)}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : null}

            {rows.length > 0 ? (
              <div
                className="acct-pills desktop-only"
                role="group"
                aria-label={t("nav.accountFilters")}
              >
                <button
                  type="button"
                  className="btn-pill"
                  aria-pressed={filterAccount === "all"}
                  onClick={() => setFilterAccount("all")}
                >
                  {t("nav.all")}
                </button>
                {accounts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="btn-pill"
                    aria-pressed={filterAccount === a.id}
                    onClick={() => setFilterAccount(a.id)}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            ) : null}

            {rows.length > 0 ? (
              <button
                type="button"
                className="desktop-only"
                onClick={() => setQuickAddOpen(true)}
              >
                <Plus size={15} /> {t("nav.quickAdd")}{" "}
                <span className="mono">⌘K</span>
              </button>
            ) : null}

            <button
              type="button"
              className="btn-ghost btn-icon"
              aria-label={t("nav.help")}
              title={t("nav.help")}
              onClick={() => setShowHelp(true)}
            >
              <CircleHelp size={15} />
            </button>

            {rows.length === 0 ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                aria-expanded={showTools}
                onClick={() => setShowTools(true)}
              >
                <SlidersHorizontal size={14} /> {t("nav.tools")}
              </button>
            ) : null}

            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-label={t("nav.toggleText")}
              aria-pressed={largeText}
              onClick={toggleTextSize}
            >
              {largeText ? "A-" : "A+"}
            </button>

            <button
              type="button"
              className="btn-ghost btn-icon"
              aria-label={t("nav.toggleTheme")}
              onClick={toggleTheme}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {lockEnabled ? (
              <button
                type="button"
                className="btn-ghost btn-icon"
                aria-label={t("nav.lock")}
                onClick={() =>
                  work(async () => {
                    await api("security/lock", "{}");
                    setLocked(true);
                  })
                }
              >
                <Lock size={15} />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Mobile horizontally scrollable account chips */}
      {rows.length > 0 ? (
        <div className="mobile-acct-bar">
          <div
            className="acct-pills"
            role="group"
            aria-label={t("nav.accountFilters")}
          >
            <button
              type="button"
              className="btn-pill"
              aria-pressed={filterAccount === "all"}
              onClick={() => setFilterAccount("all")}
            >
              {t("nav.all")}
            </button>
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                className="btn-pill"
                aria-pressed={filterAccount === a.id}
                onClick={() => setFilterAccount(a.id)}
              >
                {a.name}
              </button>
            ))}
          </div>
      {rows.length > 0 && section !== "insights" ? (
        <button
          type="button"
          className="mobile-talk-fab"
          aria-label={
            recording
              ? "Stop recording and ask Undiyal"
              : voiceBusy
                ? "Undiyal is working"
                : "Talk to Undiyal"
          }
          aria-pressed={recording}
          disabled={voiceBusy && !recording}
          onClick={() => {
            if (recording) {
              recorder.current?.stop();
              return;
            }
            setInbox(false);setSection("insights");
            setVoiceRequest((n) => n + 1);
          }}
        >
          {recording ? <Square size={17} /> : <Mic size={17} />}
          <span>{recording ? t("nav.stop") : voiceBusy ? t("nav.working") : t("nav.talk")}</span>
        </button>
      ) : null}


        </div>
      ) : null}

      <main className="bento-main" data-inbox={readingInbox}>
        {rows.length>0 && <div className="folio">
          <h1 tabIndex={-1}>{readingInbox?inboxLabel:section==="overview"?(setup.language==="en"&&selectedMonth===currentMonth&&monthScope?"Today":t("nav.overview")):section==="transactions"?t("nav.transactions"):t("nav.insights")}</h1>
          {reviewCount>0&&<button className="inbox-link" aria-expanded={readingInbox} onClick={()=>setInbox(v=>!v)}>{readingInbox?"← "+t(`nav.${section}` as const):inboxLabel+" ("+reviewCount+")"}</button>}
          {!readingInbox&&<button className="btn-ghost" onClick={()=>{setQuickMode("import");setQuickAddOpen(true)}}><Upload size={16}/>{t("empty.importCta")}</button>}
        </div>}
        {note || merchantUndo ? (
          <div className="inline-row" style={{ alignSelf: "flex-start" }}>
            {note ? (
              <div className="badge badge-ok" role="status">
                {note}
              </div>
            ) : null}
            {merchantUndo ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={busy}
                title={merchantUndo.label ? `Undo: ${merchantUndo.label}` : undefined}
                onClick={handleMerchantUndo}
              >
                Undo merchant change
              </button>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <div className="badge badge-err" role="alert" style={{ alignSelf: "flex-start" }}>
            {error}
          </div>
        ) : null}

        {!rows.length ? (
          <section className="empty-home" aria-labelledby="empty-title">
            <div className="empty-hero">
              <span className="badge">{t("empty.kicker")}</span>
              <h1 id="empty-title" className="welcome-title">
                {t("empty.title")}
              </h1>
              <p className="hero-sub">{t("empty.sub")}</p>
              <div className="welcome-actions">
                <button
                  type="button"
                  onClick={() => {
                    void pickStatement().then(files=>{if(files.length)void work(()=>handleFiles(files))});
                    setQuickMode("import");
                    setQuickAddOpen(true);
                  }}
                >
                  <Upload size={16} /> {t("empty.importCta")}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setQuickMode("manual");
                    setQuickAddOpen(true);
                  }}
                >
                  <Plus size={16} /> {t("empty.addCta")}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={busy}
                  onClick={() => void work(() => startExample())}
                >
                  <ReceiptText size={16} /> {t("empty.exampleCta")}
                </button>
              </div>
              <p className="hero-sub empty-example-note">
                {t("empty.exampleNote")}
              </p>
              <p className="hero-sub empty-privacy-note">
                {t("empty.privacy")}
              </p>
              <div className="empty-secondary-actions">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    setTourOnFinish(null);
                    setShowTour(true);
                  }}
                >
                  <Compass size={15} /> {t("empty.tourCta")}
                </button>
              </div>
            </div>
            <details className="empty-more">
              <summary>{t("empty.tipHeading")}</summary>
              <ul className="empty-tips">
                <li>{t("empty.tip1")}</li>
                <li>{t("empty.tip2")}</li>
                <li>{t("empty.tip3")}</li>
              </ul>
            </details>
          </section>
        ) : (
          <>
            {example ? (
              <section className="example-banner" aria-label={t("ui.example")}>
                <div>
                  <small>{t("example.badge")}</small>
                  <h2>
                    {rows.some((r) => r.category === "Other")
                      ? t("example.title")
                      : t("example.titleReview")}
                  </h2>
                  <span>{t("example.note")}</span>
                </div>
                <a href="/undiyal/">{t("example.blank")} →</a>
              </section>
            ) : null}

            {section === "overview" ? (
              <section
                aria-label={t("nav.overview")}
                className="section-stack home-overview"
              >
                <div className="home-top-grid">
                  <HomeSummaryCard
                    summary={summary}
                    overallBudget={overallBudget}
                    monthLabel={formatMonthLabel(selectedMonth)}
                    todayISO={todayISO}
                    selectedMonth={selectedMonth}
                    dailyLimitPaise={dailyLimitPaise}
                    spentTodayPaise={spentTodayPaise}
                    onViewTransactions={() => setSection("transactions")}
                    onViewInsights={() => setSection("insights")}
                    onReview={() => {
                      setFilterNeedsReview(true);
                      setFilterCat("all");
                      setFilterSearch("");
                      setSection("transactions");
                    }}
                    onOpenBudgets={() => {
                      setToolTab("budgets");
                      setShowTools(true);
                    }}
                    t={t}
                  />
                  <ActionableInsightCard
                    summary={summary}
                    categoryTotals={categoryTotals}
                    overallBudget={overallBudget}
                    reviewPaymentCount={reviewPaymentCount}
                    month={selectedMonth}
                    todayISO={todayISO}
                    onReview={() => {
                      setFilterNeedsReview(true);
                      setFilterCat("all");
                      setFilterSearch("");
                      setSection("transactions");
                    }}
                    onOpenBudgets={() => {
                      setToolTab("budgets");
                      setShowTools(true);
                    }}
                    onViewInsights={() => setSection("insights")}
                    onViewCategory={(category) => {
                      setFilterCat(category);
                      setFilterSearch("");
                      setFilterNeedsReview(false);
                      setSection("transactions");
                    }}
                    onAddExpense={() => {
                      setQuickMode("manual");
                      setQuickAddOpen(true);
                    }}
                    t={t}
                  />
                </div>
                {recentPayments.length>0 && <section className="daybook">
                  <h2>{setup.language==="en"?"Recent payments":t("nav.transactions")}</h2>
                  {recentPayments.map((row,i)=><div key={row.id||i}>
                    <PayeeIcon category={row.category}/><time dateTime={row.date}>{row.date.slice(8)}/{row.date.slice(5,7)}</time>
                    <strong>{merchantTitle(row)}</strong><span>{row.category}</span>
                    <b>{row.direction==="credit"?"+":""}{price(row.paise)}</b>
                  </div>)}
                </section>}
                {selectedMonth===todayISO.slice(0,7)&&filterAccount==="all"&&<Payday
                  today={todayISO} rows={rows} bills={bills} monthly={monthlyIncomePaise(setup)}
                  daily={setup.incomeCycle==="daily"?setup.incomePaise:0}
                  tamil={setup.language==="ta"} plan={plan}
                  save={next=>{
                    setPlan(next)
                    if(next)memory.setItem("undiyal_payday",JSON.stringify(next))
                    else memory.removeItem("undiyal_payday")
                  }}
                />}
                <UpcomingBillsCard
                  className="home-upcoming"
                  bills={bills}
                  onAddBill={addBill}
                  onMarkPaid={markBillPaid}
                  t={t}
                />
                <div className="bento-grid-12">
                  <DailyBurnChart
                    rows={filteredRows}
                    selectedMonth={selectedMonth}
                    dailyLimitPaise={dailyLimitPaise}
                    dailyNet={ledgerTotals.daily}
                  />
                  <CategoryCapsCard
                    categoryTotals={categoryTotals}
                    budgets={budgets}
                  />
                </div>
              </section>
            ) : null}

            {merchantPanel(rows, true, readingInbox)}

            {section === "insights" ? (
              <>
                {chartRows.length>0 && <section className="spend-lines">
                  <header className="comparison">
                    <div><span>{t("home.confirmed")}</span><h2>{price(summary.netSpendPaise)}</h2>
                    {previous&&<p>{delta>0?"↑":delta<0?"↓":"="} {price(Math.abs(delta))} · {formatMonthLabel(compareMonth)}</p>}</div>
                    {monthScope && <select aria-label="Compare month" value={compareOffset} onChange={e=>setCompareOffset(Number(e.target.value))}>
                      {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{formatMonthLabel(selectedMonth)} / {formatMonthLabel(shiftMonth(selectedMonth,-i-1))}</option>)}
                    </select>}
                  </header>
                  <div className="swatches"><span>{monthScope?formatMonthLabel(selectedMonth):filterFrom+" – "+filterTo}</span>
                  {monthScope&&<span>{formatMonthLabel(compareMonth)}{previous?"":" · —"}</span>}</div>
                  {chartRows.map(([name,value])=>{
                    const prior=previousCategories.get(name)||0
                    return <button className="btn-ghost" key={name} onClick={()=>{setFilterSearch("");setFilterNeedsReview(false);setFilterCat(name);setSection("transactions")}}>
                      <span>{name}</span>
                      <span className="paired-lines" aria-hidden="true"><i style={{width:Math.max(0,value)*100/ceiling+"%"}}/>{previous&&<i style={{width:Math.max(0,prior)*100/ceiling+"%"}}/>}</span>
                      <b>{price(value)}{previous&&<small>{price(prior)}</small>}</b><ArrowUpRight size={16}/>
                    </button>
                  })}
                </section>}
                {insightsData && (
                  <VoiceCoach
                    ref={voiceRef}
                    api={api}
                    data={insightsData}
                    scope={filterAccount}
                    account={
                      accounts.find((a) => a.id === filterAccount)?.name ||
                      "All accounts"
                    }
                    month={selectedMonth}
                    contextKey={[filterAccount, filterFrom, filterTo].join("|")}
                    recording={recording}
                    pct={savingPct}
                    defaultLang={setup.talkLang}
                    onBusy={setVoiceBusy}
                    record={(fn, onError) => {
                      if (recording) {
                        recorder.current?.stop();
                        return;
                      }
                      void work(async () => {
                        try {
                          await startVoice(fn, true, true, onError);
                        } catch (e) {
                          onError(
                            e instanceof Error
                              ? e.message
                              : "Microphone unavailable.",
                          );
                          throw e;
                        }
                      });
                    }}
                  />
                )}
                {insightsData && <SavingsReview rows={rows} scope={filterAccount} key={["review",filterAccount,filterFrom,filterTo].join("|")} purchases={ledgerTotals.netPurchases ?? []} data={insightsData} kinds={types} today={todayISO} tamil={setup.language==="ta"} period={monthScope?formatMonthLabel(selectedMonth):filterFrom+" – "+filterTo} review={reviewCount?()=>setInbox(true):undefined}/>}
                {insightsData && <SpendingReview rows={rows} accounts={accounts} scope={filterAccount} monthScope={monthScope} today={todayISO} tamil={setup.language==="ta"} data={insightsData} month={selectedMonth} months={monthIndex.options} types={types} options={allCategories} jump={m=>{setSelectedMonth(m);setFilterFrom(m+"-01");setFilterTo(monthEnd(m))}} save={(name,kind)=>work(async()=>{applyBatch(await api("category-types",JSON.stringify({name,kind})));notify("Saved category: "+name)})}/>}
                {insightsData && <SavingsCoach key={[filterAccount,filterFrom,filterTo].join("|")} api={api} data={insightsData} scope={filterAccount} account={accounts.find(a=>a.id===filterAccount)?.name||"All accounts"} pct={savingPct} rate={setSavingPct}/>}
              </>
            ) : null}

            {section === "transactions" ? (
              <section data-tour="review" aria-label="Transactions" className="bento-grid-12">
          <div className="bento-card col-8">
            <div className="bento-card-header">
              <h3 className="bento-card-title">
                Your Transactions ({sorted.length})
              </h3>
              <div className="inline-row">
                {lastClassificationUndo ? (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    title={`Restore the previous classification for ${lastClassificationUndo.label}`}
                    onClick={() => {
                      const undo = lastClassificationUndo;
                      const current = rows.find((r) => r.id === undo.id);
                      if (!current) {
                        setLastClassificationUndo(null);
                        notify("That transaction is no longer available to undo.");
                        return;
                      }
                      void work(async () => {
                        const b = await api(
                          "expenses/update",
                          JSON.stringify({
                            ...current,
                            ...undo.patch,
                            learnRule: false,
                          }),
                        );
                        applyBatch(b);
                        setLastClassificationUndo(null);
                        notify("Previous classification restored.");
                      });
                    }}
                  >
                    Undo classification
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    setFilterSearch("");
                    setFilterCat("all");
                    setFilterNeedsReview(false);
                  }}
                >
                  Clear filters
                </button>
              </div>
            </div>

            <div className="inline-row" style={{ marginBottom: 12 }}>
              <input
                aria-label="Search transactions"
                placeholder="Search merchant, narration, UTR..."
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
              />
              <select
                aria-label="Filter category"
                value={filterCat}
                onChange={(e) => setFilterCat(e.target.value)}
              >
                <option value="all">All categories</option>
                {allCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <label className="check-lbl">
                <input
                  type="checkbox"
                  checked={filterNeedsReview}
                  onChange={(e) => setFilterNeedsReview(e.target.checked)}
                />
                Needs review
              </label>
            </div>


            {sorted.length === 0 ? (
              <div style={{ textAlign: "center", padding: "28px 0", color: "var(--ink-muted)" }}>
                <ReceiptText size={28} />
                <p>No transactions match this filter. Tap + Quick Add or Import a statement.</p>
              </div>
            ) : (
              <RowPage rows={sorted} label="Transactions" key={JSON.stringify([filterAccount,filterFrom,filterTo,filterCat,filterSearch,filterNeedsReview])}>
                {(visibleRows) => !compactLedger ? (
                <div className="ledger-table-wrap">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>Merchant</th>
                        <th>Category</th>
                        <th>Account / Source</th>
                        <th>Date</th>
                        <th className="num">Amount</th>
                        <th className="num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((r, i) => (
                        <tr key={r.id || i}>
                          <td>
                            <div style={{ fontWeight: 600 }} title={r.originalNarration||r.item}>{merchantTitle(r)}</div>
                            {r.reference ? (
                              <small className="mono" style={{ color: "var(--ink-muted)" }}>
                                Ref {r.reference}
                              </small>
                            ) : null}
                          </td>
                          <td>
                            <span className="badge">{r.category}</span>
                            {r.needsReview ? (
                              <span className="badge badge-warn" style={{ marginLeft: 4 }}>
                                Review
                              </span>
                            ) : null}
                            <div
                              title={r.meaning ? "Manually classified" : undefined}
                              style={{ marginTop: 4, fontSize: 11, color: "var(--ink-muted)" }}
                            >
                              {meaningLabel(meaningOf(r))}
                              {r.meaning ? " · Manual" : ""}
                              {r.needsReview || (r.id && reviewIds.has(r.id)) ? (
                                <span
                                  className="badge"
                                  style={{ marginLeft: 6 }}
                                  title={
                                    r.needsReview
                                      ? "Category needs review"
                                      : "Unresolved payment match needs review"
                                  }
                                >
                                  Needs review
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <small style={{ color: "var(--ink-secondary)" }}>
                              {acctName(r.accountId)} · {r.source || "manual"}
                            </small>
                          </td>
                          <td className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                            {r.date}
                          </td>
                          <td
                            className="num tabular-amount"
                            style={{
                              fontWeight: 600,
                              color:
                                r.direction === "credit"
                                  ? "var(--accent-emerald)"
                                  : "var(--ink-primary)",
                            }}
                          >
                            {r.direction === "credit" ? "+" : ""}
                            {price(r.paise)}
                          </td>
                          <td className="num">
                            {r.id ? (
                              <div className="inline-row" style={{ justifyContent: "flex-end" }}>
                                <button
                                  type="button"
                                  className="btn-ghost btn-icon"
                                  aria-label="Edit transaction"
                                  onClick={() => {
                                    setLastClassificationUndo(null);
                                    setEditingRow(r);
                                    setLearnRuleOnEdit(true);
                                  }}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-ghost btn-icon"
                                  aria-label="Delete transaction"
                                  onClick={() =>
                                    work(async () =>
                                      applyBatch(
                                        await api(
                                          "expenses/delete",
                                          JSON.stringify({ id: r.id }),
                                        ),
                                      ),
                                    )
                                  }
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                ) : (
                <div className="ledger-mobile-list">
                  {visibleRows.map((r, i) => (
                    <div className="tx-card" key={r.id || i}>
                      <div>
                        <div style={{ fontWeight: 600 }} title={r.originalNarration||r.item}>{merchantTitle(r)}</div>
                        <small style={{ color: "var(--ink-muted)" }}>
                          {r.category} · {r.date}
                        </small>
                        <div
                          title={r.meaning ? "Manually classified" : undefined}
                          style={{ fontSize: 11, color: "var(--ink-muted)" }}
                        >
                          {meaningLabel(meaningOf(r))}
                          {r.meaning ? " · Manual" : ""}
                          {r.needsReview || (r.id && reviewIds.has(r.id)) ? (
                            <span
                              className="badge"
                              style={{ marginLeft: 6 }}
                              title={
                                r.needsReview
                                  ? "Category needs review"
                                  : "Unresolved payment match needs review"
                              }
                            >
                              Needs review
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div
                          className="tabular-amount"
                          style={{
                            fontWeight: 600,
                            color:
                              r.direction === "credit"
                                ? "var(--accent-emerald)"
                                : "var(--ink-primary)",
                          }}
                        >
                          {r.direction === "credit" ? "+" : ""}
                          {price(r.paise)}
                        </div>
                        <span className="badge">{r.source || "manual"}</span>
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </RowPage>
            )}

            {editingRow ? (
              <div className="card-sub stack" style={{ marginTop: 12 }}>
                <b>Edit Transaction</b>
                <div className="inline-row">
                  <input
                    value={editingRow.item}
                    onChange={(e) =>
                      setEditingRow((x) => (x ? { ...x, item: e.target.value } : x))
                    }
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={editingRow.paise / 100}
                    onChange={(e) =>
                      setEditingRow((x) =>
                        x ? { ...x, paise: Math.round(+e.target.value * 100) } : x,
                      )
                    }
                  />
                  <input
                    list="category-options" value={editingRow.category}
                    onChange={(e) =>
                      setEditingRow((x) =>
                        x ? { ...x, category: e.target.value } : x,
                      )
                    }
                  />
                  <input
                    type="date"
                    value={editingRow.date}
                    onChange={(e) =>
                      setEditingRow((x) => (x ? { ...x, date: e.target.value } : x))
                    }
                  />
                </div>
                <label className="stack" style={{ gap: 4 }}>
                  <small style={{ color: "var(--ink-muted)" }}>Meaning</small>
                  <select
                    aria-label="Transaction meaning"
                    value={editingRow.meaning || ""}
                    onChange={(e) =>
                      setEditingRow((x) =>
                        x ? { ...x, meaning: e.target.value || undefined } : x,
                      )
                    }
                  >
                    <option value="">Auto (from category)</option>
                    {MONEY_MEANINGS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="inline-row">
                  <button type="button" onClick={()=>recording?recorder.current?.stop():work(()=>startVoice(category=>setEditingRow(x=>x?.id===editingRow.id?{...x,category}:x)))}>{recording?"Stop":"Speak category"}</button>
                  <label className="check-lbl">
                    <input
                      type="checkbox"
                      checked={learnRuleOnEdit}
                      onChange={(e) => setLearnRuleOnEdit(e.target.checked)}
                    />
                    Remember category in this account
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      work(async () => {
                        const previous = editingRow.id
                          ? rows.find((r) => r.id === editingRow.id)
                          : undefined;
                        const saved = await api(
                          "expenses/update",
                          JSON.stringify({
                            ...editingRow,
                            learnRule: learnRuleOnEdit,
                          }),
                        );
                        applyBatch(saved);
                        const savedRow =
                          (saved.expenses || []).find(
                            (r) => r.id === editingRow.id,
                          ) || editingRow;
                        if (
                          previous &&
                          editingRow.id &&
                          (previous.category !== savedRow.category ||
                            (previous.meaning || "") !==
                              (savedRow.meaning || ""))
                        ) {
                          setLastClassificationUndo({
                            id: editingRow.id,
                            patch: {
                              category: previous.category,
                              meaning: previous.meaning || undefined,
                              needsReview: previous.needsReview,
                            },
                            label: editingRow.item || "transaction",
                          });
                        }
                        setEditingRow(null);
                      })
                    }
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setEditingRow(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </div>
              </section>
            ) : null}

            {section === "insights" ? (
              <>
                {/* Insights & Trends Row */}
                {insightsData ? (
          <InsightsCard rows={rows} filterAccount={filterAccount} from={filterFrom} to={filterTo}
            insightsData={insightsData}
            insightBullets={insightBullets}
            insightMode={insightMode}
            insightConsent={insightConsent}
            insightLang={insightLang}
            busy={busy}
            aiCatPreview={aiCatPreview}
            aiCatChecked={aiCatChecked}
            onInsightConsentChange={setInsightConsent}
            onExplain={(lang) =>
              work(async () => {
                setInsightLang(lang);
                const res = await api<{
                  insights: InsightsData;
                  bullets: string[];
                  mode: "offline" | "sarvam";
                }>(
                  "ai/insights",
                  JSON.stringify({
                    consent: insightConsent,
                    lang,
                    accountId: filterAccount,
                    from: filterFrom,
                    to: filterTo,
                  }),
                );
                setInsightsData(res.insights);
                setInsightBullets(res.bullets || []);
                setInsightMode(res.mode);
              })
            }
            onOpenAiCategorizePreview={() =>
              work(() => openAiCategorizePreview("saved"))
            }
            onToggleAiCatChecked={(hintId, checked) =>
              setAiCatChecked((old) => ({ ...old, [hintId]: checked }))
            }
            onSendAiCategorize={() => work(sendAiCategorize)}
            onCloseAiCatPreview={() => setAiCatPreview(null)}
          />
        ) : null}

          <TrendsPanel
            periodLabel={formatMonthLabel(selectedMonth)}
            summary={summary}
            overallBudget={overallBudget}
            singleMonth={true}
            budgets={budgets}
            monthlyTotals={monthlyTotals}
            categoryTotals={categoryTotals}
            shareText={shareText}
            onGenerateShare={() =>
              setShareText(
                buildTotalsOnlyShare({
                  periodLabel: formatMonthLabel(selectedMonth),
                  netSpendPaise: summary.netSpendPaise,
                  grossDebitsPaise: summary.grossDebitsPaise,
                  excludedPaise: summary.excludedDebitsPaise,
                  refundsPaise: summary.refundsPaise,
                  budgetPaise: overallBudget,
                  categories: categoryTotals,
                }),
              )
            }
            onCopyShare={() => {
              void navigator.clipboard?.writeText(shareText);
              notify("Totals-only summary copied.");
            }}
            onCloseShare={() => setShareText("")}
          />
              </>
            ) : null}
          </>
        )}
      </main>

      {/* Mobile Sticky Thumb-Zone Action Bar */}
      {rows.length > 0 ? (
      <nav className="mobile-bottom-bar" aria-label={t("nav.sections")}>
        <div className="mobile-nav-group">
          <button
            type="button"
            className="mobile-nav-btn"
            onClickCapture={()=>setInbox(false)}
            aria-pressed={section === "overview"}
            onClick={() => setSection("overview")}
          >
            <LayoutGrid size={18} />
            {t("nav.overview")}
          </button>
          <button
            type="button"
            className="mobile-nav-btn"
            onClickCapture={()=>setInbox(false)}
            aria-pressed={section === "insights"}
            onClick={() => setSection("insights")}
          >
            <BarChart3 size={18} />
            {t("nav.insights")}
          </button>
        </div>
        <button
          type="button"
          className="mobile-fab"
          aria-label={t("empty.addCta")}
          onClick={() => setQuickAddOpen(true)}
        >
          <Plus size={22} />
        </button>
        <div className="mobile-nav-group">
          <button
            type="button"
            className="mobile-nav-btn"
            onClickCapture={()=>setInbox(false)}
            aria-pressed={section === "transactions"}
            onClick={() => setSection("transactions")}
          >
            <List size={18} />
            {t("nav.transactions")}
          </button>
          <button
            type="button"
            className="mobile-nav-btn"
            onClick={() => setShowTools(true)}
          >
            <SlidersHorizontal size={18} />
            {t("nav.tools")}
          </button>
        </div>
      </nav>
      ) : null}

      {/* Responsive Quick-Add Modal (Desktop) / Bottom Sheet (Mobile) */}
      {quickAddOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Add Expense"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickAddOpen(false);
          }}
        >
          <div
            className="modal-sheet stack"
            onTouchStart={(e) => { touchStartY.current = (e.target as HTMLElement).classList.contains("sheet-handle") ? e.touches[0].clientY : null;
            }}
            onTouchEnd={(e) => {
              if (
                touchStartY.current !== null &&
                e.changedTouches[0].clientY - touchStartY.current > 80
              ) {
                setQuickAddOpen(false);
              }
              touchStartY.current = null;
            }}
          >
            <div className="sheet-handle" />
            <div className="bento-card-header" style={{ marginBottom: 4 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>
                {draft.length || draftCredits.length
                  ? "Review Statement / Batch"
                  : "Add Expense"}
              </h2>
              <button
                type="button"
                className="btn-ghost btn-icon"
                aria-label="Close"
                onClick={() => setQuickAddOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            {!draft.length && !draftCredits.length ? (
              <>
                <div className="inline-row">
                  {(
                    [
                      ["manual", "Quick Add", Plus],
                      ["text", "Text", Type],
                      ["voice", "Voice", Mic],
                      ["import", "Import CSV/PDF", Upload],
                    ] as const
                  ).map(([k, lbl, Icon]) => (
                    <button
                      key={k}
                      type="button"
                      className="btn-pill"
                      aria-pressed={quickMode === k}
                      onClick={() => setQuickMode(k)}
                    >
                      <Icon size={14} /> {lbl}
                    </button>
                  ))}
                </div>

                {accounts.length>0&&<div className="inline-row"><label className="check-lbl">{t("ui.accounts")}<select aria-label="Entry account"
                      value={entryAccountId}
                      onChange={(e) => setEntryAccountId(e.target.value)}
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label></div>}

                {quickMode === "manual" ? (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const paise = Math.round(Number(mAmt) * 100);
                      if (!mItem.trim() || paise <= 0) return;
                      void work(async () => {
                        const b = await api(
                          "expenses",
                          JSON.stringify({
                            expenses: [
                              {
                                accountId: entryAccountId,
                                item: mItem.trim(),
                                category: mCat,
                                date: mDate,
                                paise,
                                direction: "debit",
                                source: "manual",
                              },
                            ],
                          }),
                        );
                        applyBatch(b);
                        setMItem("");
                        setMAmt("");
                        setQuickAddOpen(false);
                        if (rows.length === 0) setSection("insights");
                        notify(
                          "Expense saved." +
                            (b.duplicatesSkipped
                              ? ` ${b.duplicatesSkipped} duplicate(s) skipped.`
                              : ""),
                        );
                      });
                    }}
                  >
                    <div className="inline-row">
                      <input
                        ref={manualAmtRef}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        placeholder="Amount (₹)"
                        value={mAmt}
                        onChange={(e) => setMAmt(e.target.value)}
                        required
                      />
                      <input
                        placeholder="Merchant / Item (e.g. Chai)"
                        value={mItem}
                        onChange={(e) => setMItem(e.target.value)}
                        required
                      />
                      <input
                        type="date"
                        value={mDate}
                        onChange={(e) => setMDate(e.target.value)}
                        required
                      />
                    </div>
                    <div className="inline-row">
                      {[...new Set([...quickCats,...Object.keys(types)])].map((c) => (
                        <button
                          key={c}
                          type="button"
                          className="btn-pill"
                          aria-pressed={mCat === c}
                          onClick={() => setMCat(c)}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !mItem.trim() || Number(mAmt) <= 0}
                    >
                      <Check size={15} /> Save Expense
                    </button>
                  </form>
                ) : quickMode === "text" ? (
                  <div className="stack">
                    <small>Try “I spent fifty rupees on tea today.” Simple purchases work offline. Other descriptions need AI.</small>
                    <small>Dictate sends up to 25 seconds of audio to Sarvam AI for transcription. Check the text before previewing.</small>
                    <button type="button" disabled={busy} onClick={()=>{if(recording){recorder.current?.stop();return} void work(async()=>{await startVoice(undefined,false,false,undefined,true)})}}>{recording?"Stop dictation":"Dictate expense"}</button>
                    <textarea disabled={recording}
                      aria-label="Expense description"
                      placeholder="Chai ₹20, petrol ₹500 aur lunch ₹180"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={recording || busy || !text.trim()}
                      onClick={() =>
                        work(async () =>
                          parseEntry(text),
                        )
                      }
                    >
                      Preview expenses <ArrowRight size={16} />
                    </button>
                  </div>
                ) : quickMode === "voice" ? (
                  <div className="stack" style={{ textAlign: "center", padding: "18px 0" }}>
                    <label>Example language
                      <select value={exampleLang||setup.talkLang} onChange={e=>setExampleLang(e.target.value as TalkLang)}>
                        {Object.entries(TALK_LANG_LABELS).map(([id,name])=><option key={id} value={id}>{name}</option>)}
                      </select>
                    </label>
                    <strong>{voiceExamples[exampleLang||setup.talkLang]}</strong>
                    <small>Speech is detected automatically. Enable AI before recording, then check the preview before saving.</small>
                    <AudioLines size={32} style={{ margin: "auto" }} />
                    <p className="hero-sub">
                      {recording
                        ? "Listening… Tap Stop when finished."
                        : "Speak your expense in any supported language (up to 25s)."}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        recording ? recorder.current?.stop() : work(()=>startVoice())
                      }
                    >
                      {recording ? (
                        <>
                          <Square size={15} /> Stop & preview
                        </>
                      ) : (
                        <>
                          <Mic size={15} /> Start recording
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="stack">
                    <details><summary>Advanced import settings</summary><div className="inline-row">
                      <select
                        aria-label="Date order"
                        value={dateOrder}
                        onChange={(e) =>
                          setDateOrder(e.target.value as "DMY" | "MDY")
                        }
                      >
                        <option value="DMY">Dates: DD/MM/YYYY</option>
                        <option value="MDY">Dates: MM/DD/YYYY</option>
                      </select>
                      <label className="check-lbl">
                        <input
                          type="checkbox"
                          checked={allowUnsigned}
                          onChange={(e) => setAllowUnsigned(e.target.checked)}
                        />
                        Allow unsigned positive expenses
                      </label>
                    </div>
                    </details><input
                      disabled={busy}
                      aria-label="Bank statement"
                      type="file"
                      multiple
                      accept=".csv,.pdf,.xlsx,.xls,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => {
                        const fl = e.target.files;
                        if (fl && fl.length > 0) {
                          void work(async () => handleFiles(Array.from(fl)));
                        }
                        e.target.value = "";
                      }}
                    />
                    {pendingPdf ? (
                      <form
                        className="card-sub stack"
                        autoComplete="off"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void work(async () => {
                            const pw = pdfPassword;
                            const f = pendingPdf.file;
                            setPdfPassword("");
                            setShowPdfPass(false);
                            setPendingPdf(null);
                            await processOneFile(f, pw, undefined, false, true);
                          });
                        }}
                      >
                        <small>{pendingPdf.msg}</small>
                        <div className="inline-row">
                          <input
                            type={showPdfPass ? "text" : "password"}
                            name="password"
                            autoComplete="off"
                            placeholder="PDF password"
                            value={pdfPassword}
                            onChange={(e) => setPdfPassword(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setShowPdfPass((v) => !v)}
                          >
                            {showPdfPass ? "Hide" : "Show"}
                          </button>
                          <button type="submit" disabled={busy || !pdfPassword}>
                            Unlock PDF
                          </button>
                        </div>
                      </form>
                    ) : null}
                    {scanReview ? (
                      <div className="card-sub stack">
                        <b>Scan / OCR Review ({scanReview.fileName})</b>
                        <textarea
                          placeholder="Paste or edit dated lines: 25/12/2026 Metro 65.50 DR"
                          value={scanReview.text}
                          onChange={(e) =>
                            setScanReview({
                              ...scanReview,
                              text: e.target.value,
                            })
                          }
                        />
                        <button
                          type="button"
                          disabled={!scanReview.text.trim()}
                          onClick={() =>
                            work(async () => {
                              const parsed = parsePdfLines(
                                scanReview.text.split(/\r?\n/),
                                allowUnsigned,
                              );
                              if (parsed.matched === 0) {
                                throw Error("No dated rows matched in OCR text.");
                              }
                              const b = await api<Batch>(
                                `import?accountId=${entryAccountId}&dateOrder=${dateOrder}&source=ocr`,
                                parsed.csv,
                              );
                              setScanReview(null);
                              preview(b, {
                                isPdf: true,
                                omitted: parsed.omitted,
                                omittedRows: parsed.omittedRows,
                              });
                            })
                          }
                        >
                          Parse OCR lines
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </>
            ) : (
              <>
                {allSaved ? <div style={{minWidth:0}}>
                  <h3>Already imported</h3>
                  <p>All {combinedDraft.length} payments match saved records. Review the saved merchants below without adding duplicate transactions.</p>
                  {merchantPanel(matchedSaved,true)}
                  {!matchedSaved.some(r=>r.needsReview||r.category==="Other") && <p>No unresolved matching withdrawals remain.</p>}
                  <button type="button" onClick={finishDuplicateReview}>Done</button>
                </div> : <>

                {importInfo && <StatementReview rows={draft} credits={draftCredits} />}
                {importInfo?.balanceCheck ? (
                  <div>
                    <span
                      className={`badge ${
                        importInfo.balanceCheck.status === "verified"
                          ? "badge-ok"
                          : importInfo.balanceCheck.status === "mismatch"
                            ? "badge-err"
                            : "badge-warn"
                      }`}
                    >
                      Balance check: {importInfo.balanceCheck.status}
                    </span>
                  </div>
                ) : null}

                <div className="inline-row">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void work(() => openAiCategorizePreview("draft"))}
                  >
                    Review optional Sarvam AI request
                  </button>
                </div>

                {aiCatPreview && aiCatPreview.target === "draft" ? (
                  <div className="card-sub stack">
                    <b>AI categorization preview</b>
                    <small>
                      Select generic clues to send to Sarvam AI. Nothing is sent until you confirm.
                    </small>
                    {aiCatPreview.candidates.length === 0 && <p>No safe merchant hints found. Assign a category locally for these rows.</p>}
                    {aiCatPreview.candidates.map((c) => (
                      <label className="check-lbl" key={c.hintId}>
                        <input
                          type="checkbox"
                          checked={Boolean(aiCatChecked[c.hintId])}
                          onChange={(e) =>
                            setAiCatChecked((old) => ({
                              ...old,
                              [c.hintId]: e.target.checked,
                            }))
                          }
                        />
                        <span>
                          {c.hint} ({c.tempIds.length} row
                          {c.tempIds.length === 1 ? "" : "s"})
                        </span>
                      </label>
                    ))}
                    <div className="inline-row">
                      <button
                        type="button"
                        disabled={
                          busy ||
                          aiCatPreview.candidates.every(
                            (c) => !aiCatChecked[c.hintId],
                          )
                        }
                        onClick={() => {if(aiReady())void work(sendAiCategorize)}}
                      >
                        Send selected hints to Sarvam AI
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setAiCatPreview(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                {flaggedDupIndices.length > 0 ? (
                  <div className="dup-bar" role="alert">
                    <span>
                      {flaggedDupIndices.length} possible duplicates. Skip them to import the remaining rows.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAiCatPreview(null);const drop = new Set(flaggedDupIndices);
                        setDraftCredits((old) =>
                          old.filter((_, i) => !drop.has(draft.length + i)),
                        );
                        setDraft((old) => old.filter((_, i) => !drop.has(i)));
                        setKeepDupIdx({});
                      }}
                    >
                      Skip {flaggedDupIndices.length} duplicates
                    </button>
                    <button type="button" onClick={()=>{if(window.confirm("Keep all flagged rows? Saving may count payments twice."))setKeepDupIdx(Object.fromEntries(flaggedDupIndices.map(i=>[i,true])))}}>Keep all</button>
                  </div>
                ) : null}

                {importInfo && merchantPanel(reviewDraft,false)}
                <details open={!importInfo || undefined}>
                <summary>{importInfo ? "Individual payments ("+draft.length+") · edit dates or amounts" : "Review entries"}</summary>
                <RowPage rows={draft} label="Statement payments" size={25}>
                {(payments,offset) => <div key={offset} style={{ maxHeight: 280, overflowY: "auto" }}>
                  {payments.map((r, localIndex) => {
                    const i = offset + localIndex;
                    return (
                    <div
                      className={
                        dupCandidates[i]?.isDuplicate && !keepDupIdx[i]
                          ? "edit dup"
                          : "edit"
                      }
                      key={i}
                    >
                      <div style={{minWidth:0,overflowWrap:"anywhere"}}>
                      <strong>{merchantTitle(r)}</strong> · {price(r.paise)}
                      <details><summary>Bank description</summary><div>{r.originalNarration||r.item}</div>
                      <input
                        aria-label="Item"
                        value={r.item}
                        onChange={(e) =>
                          setDraft((old) =>
                            old.map((x, j) =>
                              j === i ? { ...x, item: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      </details>
                      <button type="button" title="Send category audio to Sarvam AI for speech recognition" onClick={()=>recording?recorder.current?.stop():work(()=>startVoice(category=>{setAiCatPreview(null);setDraft(old=>old.map(x=>x===r?{...x,category,learnCategory:true,needsReview:false}:x))}))}>{recording?"Stop":"Speak category"}</button>
                      {r.learnCategory && <label><input type="checkbox" checked onChange={()=>setDraft(old=>old.map(x=>x===r?{...x,learnCategory:false}:x))}/>Remember on save</label>}
                      </div>
                      <input
                        aria-label="Amount"
                        type="number"
                        step="0.01"
                        value={r.paise / 100 || ""}
                        onChange={(e) =>
                          setDraft((old) =>
                            old.map((x, j) =>
                              j === i
                                ? { ...x, paise: Math.round(+e.target.value * 100) }
                                : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="btn-ghost btn-icon"
                        aria-label="Remove"
                        onClick={() =>
                          setDraft((old) => old.filter((_, j) => j !== i))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                      <input
                        aria-label="Category" list="category-options"
                        title={r.needsReview ? "Review this category" : "Category"}
                        style={r.needsReview ? {borderColor:"#c38420"} : undefined}
                        value={r.category}
                        onChange={(e) =>
                          setDraft((old) =>
                            old.map((x, j) =>
                              j === i ? { ...x, category: e.target.value, learnCategory:true, needsReview:false } : x,
                            ),
                          )
                        }
                      />
                      <input
                        aria-label="Date"
                        type="date"
                        value={r.date}
                        onChange={(e) =>
                          setDraft((old) =>
                            old.map((x, j) =>
                              j === i ? { ...x, date: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                  )})}
                </div>}
                </RowPage></details>

                {draftCredits.length > 0 ? (
                  <label className="check-lbl">
                    <input
                      type="checkbox"
                      checked={includeCredits}
                      onChange={(e) => setIncludeCredits(e.target.checked)}
                    />
                    Include {draftCredits.length} credit/refund row(s) (
                    {price(sum(draftCredits))})
                  </label>
                ) : null}

                <div className="inline-row" style={{ justifyContent: "space-between" }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      setDraft([]);
                      setDraftCredits([]);
                      setImportInfo(null);
                      setPendingSpreadsheet(null);
                      setMerchantUndo(u=>u?.kind==="draft"?null:u);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      flaggedDupIndices.length > 0 ||
                      (!draft.length && (!includeCredits || !draftCredits.length))
                    }
                    onClick={() =>
                      work(async () => {
                        const toSave = includeCredits
                          ? [...draft, ...draftCredits]
                          : draft;
                        const b = await api(
                          "expenses",
                          JSON.stringify({
                            expenses: toSave,
                            isImport: quickMode === "import",
                            importLabel:
                              pendingSpreadsheet?.payload.fileName ||
                              (quickMode === "import"
                                ? `Import ${toSave.length} row(s)`
                                : ""),
                          }),
                        );
                        applyBatch(b);
                        setDraft([]);
                        setDraftCredits([]);
                        setImportInfo(null);
                        setPendingSpreadsheet(null);
                        setText("");
                        setQuickAddOpen(false);
                        setLastClassificationUndo(null);
                        if (rows.length === 0) {
                          const month = toSave.map(r => r.date.slice(0,7)).sort().at(-1);
                          if (month) {
                            setSelectedMonth(month);
                            setFilterFrom(month+"-01");
                            setFilterTo(monthEnd(month));
                          }
                          setSection("insights");
                        }
                        notify(
                          (personal()
                            ? "Saved to encrypted vault."
                            : "Saved for this session.") +
                            (b.duplicatesSkipped
                              ? ` ${b.duplicatesSkipped} duplicate(s) skipped.`
                              : ""),
                        );
                      })
                    }
                  >
                    <Check size={15} /> Save {price(sum(draft))}
                  </button>
                </div>
                </>}
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Tools Drawer */}
      <ToolsDrawer
        open={showTools}
        onClose={() => setShowTools(false)}
        toolTab={toolTab}
        onSelectTab={setToolTab}
        busy={busy}
        canUndo={canUndo}
        undoEditedSince={undoEditedSince}
        undoLabel={undoLabel}
        onUndo={() => {
          const msg = undoEditedSince
            ? `Warning: you made edits after "${undoLabel}". Undo last import and discard intervening edits?`
            : `Undo "${undoLabel}" and restore prior transactions?`;
          if (!window.confirm(msg)) return;
          void work(async () => {
            applyBatch(
              await api(
                "undo",
                JSON.stringify({
                  confirm: true,
                  confirmOverwriteEdits: undoEditedSince,
                }),
              ),
            );
            notify("Last import undone.");
          });
        }}
        accounts={accounts}
        onAddAccount={(name, hasOpening, openingPaise) =>
          work(async () =>
            applyBatch(
              await api(
                "accounts",
                JSON.stringify({ name, hasOpening, openingPaise }),
              ),
            ),
          )
        }
        onDeleteAccount={(id) =>
          work(async () =>
            applyBatch(await api("accounts/delete", JSON.stringify({ id }))),
          )
        }
        budgets={budgets}
        allCategories={allCategories}
        onSaveBudget={(key, paise) =>
          work(async () =>
            applyBatch(
              await api("budgets", JSON.stringify({ key, paise })),
            ),
          )
        }
        learningPanel={
          <MoneyLab
            key={selectedMonth}
            month={selectedMonth}
            rows={rows}
            limit={overallBudget}
            income={plan?.kind==="monthly"?(planPaise(plan.income)??0):monthlyIncomePaise(setup)}
            reserve={plan?.kind==="monthly"?plan.reserve:"0"}
            unpaid={selectedMonth===todayISO.slice(0,7)?unpaidBefore(bills,monthEnd(selectedMonth)+"~"):0}
            language={setup.talkLang}
          />
        }
        reviewCount={reviewCount} reviewPanel={merchantPanel(rows,true)} ruleLabel={key => ruleLabels.get(key) || (key.startsWith("account:") ? "Saved merchant" : key)}
        rules={rules}
        assistEnabled={assistEnabled}
        onToggleAssist={setAssistEnabled}
        onSaveRule={(payee, memo, category) =>
          work(async () =>
            applyBatch(
              await api(
                "rules",
                JSON.stringify({ payee, memo, category, applyAll: true }),
              ),
            ),
          )
        }
        onDeleteRule={(id) =>
          work(async () =>
            applyBatch(await api("rules/delete", JSON.stringify({ id }))),
          )
        }
        alerts={alerts}
        defaultAccountId={entryAccountId}
        alertDraft={alertDraft}
        onChangeAlertDraft={setAlertDraft}
        onParseAlert={(alertText, accountId) =>
          work(async () => {
            setAlertDraft(
              await api<BankAlert>(
                "alerts/parse",
                JSON.stringify({ text: alertText, accountId }),
              ),
            );
          })
        }
        onSaveAlert={(draftAlert) =>
          work(async () => {
            applyBatch(await api("alerts", JSON.stringify(draftAlert)));
            setAlertDraft(null);
          })
        }
        onMatchAlerts={() =>
          work(async () => applyBatch(await api("alerts/match", "{}")))
        }
        tallyResult={tallyResult}
        onRunTally={(opts) =>
          work(async () =>
            setTallyResult(
              await api<TallyResponse>("tally", JSON.stringify(opts)),
            ),
          )
        }
        trash={trash}
        onRestoreRow={(id) =>
          work(async () =>
            applyBatch(await api("expenses/restore", JSON.stringify({ id }))),
          )
        }
        lockEnabled={lockEnabled}
        recoveryKeyShown={recoveryKeyShown}
        onEnableLock={(passphrase) =>
          work(async () => {
            const res = await api<{ recoveryKey: string; lockEnabled: boolean }>(
              "security/enable",
              JSON.stringify({ passphrase }),
            );
            setLockEnabled(res.lockEnabled);
            setRecoveryKeyShown(res.recoveryKey);
          })
        }
        onChangePassphrase={(currentPassphrase, newPassphrase) =>
          work(async () => {
            await api(
              "security/change",
              JSON.stringify({ currentPassphrase, newPassphrase }),
            );
            notify("Passphrase updated.");
          })
        }
        onExportBackup={async (passphrase) => {
          const env = await api<unknown>(
            "backup/export",
            JSON.stringify({ passphrase }),
          );
          return JSON.stringify(env, null, 2);
        }}
        onRestoreBackup={(passphrase, backupJson) =>
          work(async () => {
            applyBatch(
              await api(
                "backup/restore",
                JSON.stringify({
                  passphrase,
                  backup: JSON.parse(backupJson),
                }),
              ),
            );
            notify("Backup validated and restored.");
          })
        }
        onResetLedger={() =>
          work(async () => {
            applyBatch(
              await api("ledger/reset", JSON.stringify({ confirm: true })),
            );
            notify("Ledger transactions cleared. Accounts and rules kept.");
          })
        }
        setup={setup}
        t={t}
        onSaveSetup={async (payload) => {
            const b = await api<Batch>("setup", JSON.stringify(payload));
            applyBatch(b);
            notify(t("setup.saved"));
          }
        }
        onResetWorkspace={() => work(resetWorkspace)}
        onTakeTour={() => {
          setShowTools(false);
          setTourOnFinish(null);
          setShowTour(true);
        }}
      />

      <QuickTour
        hasRows={rows.length>0}
        switchSection={setSection}
        open={showTour}
        t={t}
        finishLabel={tourOnFinish ? t("tour.start") : t("tour.done")}
        onClose={(start) => void handleTourClose(start)}
      />

      <HelpSheet
        open={showHelp}
        t={t}
        onClose={() => setShowHelp(false)}
        onTour={() => {
          setTourOnFinish(null);
          setShowTour(true);
        }}
      />
    </>
  );
}
