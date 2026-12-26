"use client";
import {SpendingReview} from "./components/SpendingReview";
import {SavingsCoach} from "./components/SavingsCoach";
import { MerchantReview } from "./components/MerchantReview";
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
  IndianRupee,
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
} from "lucide-react";
import { DEMO_STATEMENT_CSV } from "./demoData";
import {
  wav,
  statementFile,
  findDuplicateCandidates,
  isExcludedCategory,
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
  type SummaryResult,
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
  HeroBentoRow,
  DailyBurnChart,
  CategoryCapsCard,
  UpcomingBillsCard,
  type UpcomingBill,
} from "./components/BentoTelemetry";

const price = formatINR;
function merchantTitle(r:Row){
 const raw=r.originalNarration||r.item;
 if(r.item!==raw)return r.item;
 const parts=raw.split("/").map(v=>v.trim());
 if(parts[0]?.toUpperCase()==="UPI"){
 const explicit=/^(dr|cr)$/i.test(parts[1])?parts[3]:parts[1];
 const vendor=parts.find(t=>t.includes("@"))?.split("@")[0];
 for(const candidate of [explicit,vendor,r.payee]){
 if(candidate && /[a-z]{3}/i.test(candidate) && !/^(upi|paytm|phonepe|payment|merchant|yesb|icic|hdfc|sbin)$/i.test(candidate))return candidate.replace(/[._]+/g," ");
 }
 return "UPI payment";
 }
 return r.payee || raw;
}
const sum = (rows: Row[]) => rows.reduce((n, r) => n + r.paise, 0);
const quickCats = ["Dining", "Groceries", "Travel", "Bills", "Shopping", "Other"];

class LockedError extends Error {
  constructor() {
    super("Ledger is locked.");
  }
}

async function api<T = Batch>(path: string, body?: BodyInit): Promise<T> {
  const res = await fetch("/api/" + path, {
    method: body !== undefined ? "POST" : "GET",
    body,
    headers: { "X-PaisaBol": "1" },
    cache: "no-store",
  });
  if (res.status === 423) throw new LockedError();
  if (!res.ok)
    throw Error(
      res.status === 422
        ? await res.text()
        : "Cannot reach the local Go server.",
    );
  return res.json();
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

function computeClientSummary(
  rows: Row[],
  accounts: AccountInfo[],
  accountId: string,
  from: string,
  to: string,
): SummaryResult {
  const filtered = rows.filter((r) => {
    if (accountId !== "all" && (r.accountId || "default") !== accountId)
      return false;
    if (from && r.date < from) return false;
    if (to && r.date > to) return false;
    return true;
  });
  let hasOpening = false;
  let openingPaise = 0;
  for (const a of accounts) {
    if ((accountId === "all" || a.id === accountId) && a.hasOpening) {
      hasOpening = true;
      openingPaise += a.openingPaise || 0;
    }
  }
  let grossDebitsPaise = 0;
  let excludedDebitsPaise = 0;
  let eligibleDebitsPaise = 0;
  let totalCreditsPaise = 0;
  const debits: Row[] = [];
  const credits: Row[] = [];
  for (const r of filtered) {
    if (r.direction === "credit") {
      totalCreditsPaise += r.paise;
      credits.push(r);
    } else {
      grossDebitsPaise += r.paise;
      if (isExcludedCategory(r.category)) {
        excludedDebitsPaise += r.paise;
      } else {
        eligibleDebitsPaise += r.paise;
        debits.push(r);
      }
    }
  }
  const rem = new Map<string, number>();
  debits.forEach((d, idx) => rem.set(d.id || String(idx), d.paise));
  let refundsPaise = 0;
  const uncertainRefundIds: string[] = [];
  const refundCategories = new Map<Row, string>();
  for (const c of credits) {
    if (c.category.trim().toLowerCase() !== "refund" && !c.matchedRefundTo)
      continue;
    let matchedKey = "";
    if (c.matchedRefundTo && (rem.get(c.matchedRefundTo) || 0) >= c.paise) {
      matchedKey = c.matchedRefundTo;
    }
    if (!matchedKey && c.reference?.trim()) {
      const ref = c.reference.trim().toLowerCase();
      const cands = debits.filter(
        (d, idx) =>
          (d.accountId || "default") === (c.accountId || "default") &&
          d.reference?.trim().toLowerCase() === ref &&
          (rem.get(d.id || String(idx)) || 0) >= c.paise,
      );
      if (cands.length === 1) matchedKey = cands[0].id || "";
    }
    if (!matchedKey) {
      const cn = c.item.trim().toLowerCase();
      const cands = debits.filter((d, idx) => {
        if ((d.accountId || "default") !== (c.accountId || "default"))
          return false;
        if ((rem.get(d.id || String(idx)) || 0) < c.paise) return false;
        const dn = d.item.trim().toLowerCase();
        return dn === cn || (cn && dn && (cn.includes(dn) || dn.includes(cn)));
      });
      if (cands.length === 1) matchedKey = cands[0].id || "";
    }
    if (matchedKey) {
      refundCategories.set(
        c,
        debits.find((d) => d.id === matchedKey)?.category || "Refund",
      );
      rem.set(matchedKey, (rem.get(matchedKey) || 0) - c.paise);
      refundsPaise += c.paise;
    } else {
      if (c.id) uncertainRefundIds.push(c.id);
      if (c.category.trim().toLowerCase() === "refund") {
        refundCategories.set(c, "Refund");
        refundsPaise += c.paise;
      }
    }
  }
  const netSpendPaise = eligibleDebitsPaise - refundsPaise;
  const closingPaise = hasOpening
    ? openingPaise + totalCreditsPaise - grossDebitsPaise
    : 0;
  return {
    accountId,
    hasOpening,
    openingPaise,
    closingPaise,
    grossDebitsPaise,
    excludedDebitsPaise,
    eligibleDebitsPaise,
    totalCreditsPaise,
    refundsPaise,
    netSpendPaise,
    uncertainRefundIds,
  };
}

export default function Home() {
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
  const [toolTab, setToolTab] = useState<ToolTab>("accounts");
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
  const [savedAiDrafts, setSavedAiDrafts] = useState<Row[]>([]);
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

  // Upcoming Recurring Bills (localStorage)
  const [bills, setBills] = useState<UpcomingBill[]>([]);

  // Security
  const [lockEnabled, setLockEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [unlockPass, setUnlockPass] = useState("");
  const [recoverMode, setRecoverMode] = useState(false);
  const [recoverKeyInput, setRecoverKeyInput] = useState("");
  const [newPassInput, setNewPassInput] = useState("");
  const [recoveryKeyShown, setRecoveryKeyShown] = useState("");

  // Load theme & bills from localStorage
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("undiyal_theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
      if (localStorage.getItem("undiyal_text_scale") === "large") {
        setLargeText(true);
        document.documentElement.setAttribute("data-text", "large");
      }
      const savedBills = localStorage.getItem("undiyal_upcoming_bills");
      if (savedBills) {
        setBills(JSON.parse(savedBills));
      } else {
        setBills([
          {
            id: "b_net",
            title: "Fiber Broadband",
            category: "Bills",
            paise: 99900,
            dueDate: currentMonth + "-28",
          },
          {
            id: "b_mob",
            title: "Mobile Postpaid",
            category: "Bills",
            paise: 49900,
            dueDate: currentMonth + "-30",
          },
        ]);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentMonth]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("undiyal_theme", next);
    } catch {}
  }

  function toggleTextSize() {
    const next = !largeText;
    setLargeText(next);
    if (next) document.documentElement.setAttribute("data-text", "large");
    else document.documentElement.removeAttribute("data-text");
    try {
      localStorage.setItem("undiyal_text_scale", next ? "large" : "normal");
    } catch {}
  }

  function saveBills(next: UpcomingBill[]) {
    setBills(next);
    try {
      localStorage.setItem("undiyal_upcoming_bills", JSON.stringify(next));
    } catch {}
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

  function applyBatch(b: Batch) {
    setRows(b.expenses || []);
    setTrash(b.trash || []);
    if (b.accounts && b.accounts.length > 0) setAccounts(b.accounts);
    setTypes(b.categoryTypes||{});
    setBudgets(b.budgets || {});
    setRules(b.rules || []);
    setAlerts(b.alerts || []);
    setCanUndo(Boolean(b.canUndo));
    setUndoEditedSince(Boolean(b.undoEditedSince));
    setUndoLabel(b.undoLabel || "");
  }

  async function refreshAll() {
    const sec = await api<{ lockEnabled: boolean; locked: boolean }>(
      "security/status",
    );
    setLockEnabled(sec.lockEnabled);
    setLocked(sec.locked);
    if (!sec.locked) {
      applyBatch(await api("expenses"));
    }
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

  async function handleFiles(files: FileList) {
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        await processOneFile(f, undefined, undefined, i > 0);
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
                : `Enter local password for ${f.name} (never stored):`,
          });
          return;
        }
        throw e;
      }
    }
  }

  // First-run sample: load a synthetic statement straight into the review sheet.
  async function loadDemoStatement() {
    setQuickMode("import");
    setQuickAddOpen(true);
    await work(async () => {
      const file = new File([DEMO_STATEMENT_CSV], "demo-statement.csv", {
        type: "text/csv",
      });
      await processOneFile(file, undefined, undefined, false, true);
    });
  }

  async function startVoice(onCategory?: (c:string)=>void,inline=false,question=false,onError?:(message:string)=>void) {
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
        if(onCategory){
          void work(async()=>{
            try {
              const result=await api<Batch>("category-voice",await wav(new Blob(parts,{type:r.mimeType})));
              const spoken=(result.transcript||"").replace(/[.!?]+$/,"").trim();
              if(!spoken)throw Error("No category heard. Please try again.");
              if(question){onCategory(spoken);return}
              const translations:Record<string,string>={"மளிகை":"Groceries","உணவு":"Food","சாப்பாடு":"Food","பயணம்":"Travel","போக்குவரத்து":"Travel","வாடகை":"Rent","மருத்துவம்":"Health","மருந்து":"Health","பெட்ரோல்":"Fuel","எரிபொருள்":"Fuel","கல்வி":"Education","வாகனம்":"Vehicle & parts","பொழுதுபோக்கு":"Entertainment","கடை":"Shopping","மின்சாரம்":"Bills","maligai":"Groceries","unavu":"Food","vadagai":"Rent","payanam":"Travel"};
              const match=Object.keys(translations).find(k=>spoken.toLowerCase().includes(k));
              const proposed=match?translations[match]:allCategories.find(c=>spoken.toLowerCase().includes(c.toLowerCase()))||spoken;
              const category=inline?proposed:window.prompt("Confirm the category. Save to remember it for this account.",proposed)?.trim();
              if(category)onCategory(category);
            } catch (e) {
              onError?.(e instanceof Error ? e.message : "Could not understand the recording. Please try again.");
              throw e;
            }
          });
          return;
        }
        void work(async () =>
          preview(
            await api(
              "voice",
              await wav(new Blob(parts, { type: r.mimeType })),
            ),
          ),
        );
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
    res.candidates.forEach((c) => {
      checked[c.hintId] = true;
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
    if (aiCatPreview.target === "draft") {
      setDraft((old) =>
        old.map((r, idx) => {
          const tid = String(idx);
          for (const c of selected) {
            if (!r.learnCategory && c.tempIds.includes(tid)) {
              const s = sugMap.get(c.hintId);
              if (s)
                return { ...r, category: s.category, needsReview: true };
            }
          }
          return r;
        }),
      );
    } else {
      const updatedList: Row[] = [];
      for (const r of rows) {
        const tid = r.id || "";
        for (const c of selected) {
          if (c.tempIds.includes(tid)) {
            const s = sugMap.get(c.hintId);
            if (s)
              updatedList.push({
                ...r,
                category: s.category,
                needsReview: s.needsReview,
              });
          }
        }
      }
      setSavedAiDrafts(updatedList);
    }
    setAiCatPreview(null);
    notify(
      res.offline
        ? `Offline fallback: ${res.warning || "marked items for review."}`
        : "Sarvam AI category suggestions applied for your review (not saved yet).",
    );
  }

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
      if (filterNeedsReview && !r.needsReview) return false;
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
  ]);

  const summary = useMemo(
    () =>
      computeClientSummary(
        rows,
        accounts,
        filterAccount,
        filterFrom,
        filterTo,
      ),
    [rows, accounts, filterAccount, filterFrom, filterTo],
  );

  const categoryTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of filteredRows) {
      if (r.direction === "credit" || isExcludedCategory(r.category)) continue;
      m.set(r.category, (m.get(r.category) || 0) + r.paise);
    }
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [filteredRows]);

  const monthlyTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of filteredRows) {
      if (r.direction === "credit" || isExcludedCategory(r.category)) continue;
      const ym = r.date.slice(0, 7);
      m.set(ym, (m.get(ym) || 0) + r.paise);
    }
    return [...m].sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredRows]);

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

  const reviewGroups = useMemo(() => {
    const g = new Map<string, { payee: string; memo: string; rows: Row[] }>();
    for (const r of rows) {
      if (!r.needsReview && r.category !== "Other") continue;
      const p = r.payee || r.item.toLowerCase();
      const m = r.memo || "";
      const k = `${p}|${m}`;
      const existing = g.get(k) || { payee: p, memo: m, rows: [] };
      existing.rows.push(r);
      g.set(k, existing);
    }
    return [...g.values()].sort((a, b) => b.rows.length - a.rows.length);
  }, [rows]);

  const sorted = useMemo(
    () => [...filteredRows].sort((a, b) => b.date.localeCompare(a.date)),
    [filteredRows],
  );

  const combinedDraft = useMemo(
    () => [...draft, ...(includeCredits ? draftCredits : [])],
    [draft, draftCredits, includeCredits],
  );

  const dupCandidates = useMemo(
    () => findDuplicateCandidates(rows, combinedDraft),
    [rows, combinedDraft],
  );
  const flaggedDupIndices = dupCandidates
    .map((c, i) => (c.isDuplicate && !keepDupIdx[i] ? i : -1))
    .filter((i) => i >= 0);

  const duplicateSet=new Set(flaggedDupIndices);
  const matchedSaved = !flaggedDupIndices.length ? [] : rows.filter(r=>r.id && r.direction!=="credit" && draft.some((d,i)=>duplicateSet.has(i)&&d.date===r.date&&d.paise===r.paise&&d.merchantKey===r.merchantKey&&findDuplicateCandidates([r],[d])[0].isDuplicate));
  const allSaved=combinedDraft.length>0 && flaggedDupIndices.length===combinedDraft.length && dupCandidates.every(c=>c.reason.startsWith("Matches saved"));
  function merchantPanel(items:Row[],saved:boolean){
    return <MerchantReview rows={items} saved={saved} busy={busy} recording={recording} title={merchantTitle}
    categories={allCategories} accountName={r=>accounts.find(a=>a.id===(r.accountId||"default"))?.name||"Default account"}
    speak={accept=>recording?recorder.current?.stop():work(()=>startVoice(accept,true))}
    apply={(changes,done)=>{
      setAiCatPreview(null);
      if(!saved){
        const updated=new Map(changes.flatMap(c=>c.items.map(r=>[r,c.category] as const)));
        setDraft(old=>old.map(r=>updated.has(r)?{...r,category:updated.get(r)!,needsReview:false,learnCategory:true}:r));done();return;
      }
      void work(async()=>{
        const selections=changes.map(({items,category})=>({key:items[0].merchantKey,ids:items.map(r=>r.id),category}));
        const b=await api<Batch>("merchant-category",JSON.stringify({selections}));
        applyBatch(b); done();
        notify("Saved "+changes.length+" merchant categories for future imports.");
      })
    }}/>;
  }
  function finishDuplicateReview(){
    setDraft([]);setDraftCredits([]);setAiCatPreview(null);setImportInfo(null);setKeepDupIdx({});setQuickAddOpen(false);
  }
  const overallBudget = budgets["overall"] || 0;
  const dailyLimitPaise = Math.round(overallBudget / Number(monthEnd(selectedMonth).slice(-2)));
  const acctName = (id?: string) =>
    accounts.find((a) => a.id === (id || "default"))?.name || "Default Account";

  if (locked) {
    return (
      <main className="bento-main" style={{ maxWidth: 420, marginTop: 48 }}>
        <div className="bento-card stack">
          <div className="bento-brand">
            <span className="bento-brand-mark">
              <IndianRupee size={16} />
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

  return (
    <>
      <header className="bento-header">
        <div className="bento-header-inner">
          <div className="bento-brand">
            <span className="bento-brand-mark">
              <IndianRupee size={16} />
            </span>
            Undiyal
          </div>

          {rows.length > 0 ? (
            <nav className="section-tabs desktop-only" aria-label="Sections">
              {(
                [
                  ["overview", "Overview"],
                  ["insights", "Insights"],
                  ["transactions", "Transactions"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="section-tab"
                  aria-pressed={section === key}
                  onClick={() => setSection(key)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="section-tab"
                aria-expanded={showTools}
                onClick={() => setShowTools(true)}
              >
                <SlidersHorizontal size={14} /> Tools
              </button>
            </nav>
          ) : null}

          <div className="bento-controls">
            <div className="month-switcher" aria-label="Month switcher">
              <button
                type="button"
                className="btn-ghost btn-icon"
                aria-label="Previous month"
                onClick={() => stepMonth(-1)}
              >
                <ChevronLeft size={15} />
              </button>
              <span>{formatMonthLabel(selectedMonth)}</span>
              <button
                type="button"
                className="btn-ghost btn-icon"
                aria-label="Next month"
                onClick={() => stepMonth(1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>

            <div className="acct-pills desktop-only" role="group" aria-label="Account filters">
              <button
                type="button"
                className="btn-pill"
                aria-pressed={filterAccount === "all"}
                onClick={() => setFilterAccount("all")}
              >
                All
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

            <button
              type="button"
              className="desktop-only"
              onClick={() => setQuickAddOpen(true)}
            >
              <Plus size={15} /> Quick Add <span className="mono">⌘K</span>
            </button>

            {rows.length === 0 ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                aria-expanded={showTools}
                onClick={() => setShowTools(true)}
              >
                <SlidersHorizontal size={14} /> Tools
              </button>
            ) : null}

            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-label="Toggle larger text"
              aria-pressed={largeText}
              onClick={toggleTextSize}
            >
              {largeText ? "A-" : "A+"}
            </button>

            <button
              type="button"
              className="btn-ghost btn-icon"
              aria-label="Toggle Light/Dark theme"
              onClick={toggleTheme}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {lockEnabled ? (
              <button
                type="button"
                className="btn-ghost btn-icon"
                aria-label="Lock Undiyal"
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
      <div className="mobile-acct-bar">
        <div className="acct-pills" role="group" aria-label="Mobile account filters">
          <button
            type="button"
            className="btn-pill"
            aria-pressed={filterAccount === "all"}
            onClick={() => setFilterAccount("all")}
          >
            All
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
      </div>

      <main className="bento-main">
        {note ? (
          <div className="badge badge-ok" role="status" style={{ alignSelf: "flex-start" }}>
            {note}
          </div>
        ) : null}
        {error ? (
          <div className="badge badge-err" role="alert" style={{ alignSelf: "flex-start" }}>
            {error}
          </div>
        ) : null}

        {!rows.length ? (
          <section className="welcome" aria-labelledby="welcome-title">
            <div className="welcome-copy">
              <span className="badge">Sarvam Year-End Hackathon · Save More Money</span>
              <h1 id="welcome-title" className="welcome-title">
                See where your money went.
                <br />
                Find what you can save.
              </h1>
              <p className="hero-sub">
                Import a bank statement or add an expense. Parsing, categories
                and insights stay on this machine — Sarvam AI only helps when
                you ask.
              </p>
              <div className="welcome-actions">
                <button
                  type="button"
                  onClick={() => {
                    setQuickMode("import");
                    setQuickAddOpen(true);
                  }}
                >
                  <Upload size={16} /> Import statement
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setQuickMode("manual");
                    setQuickAddOpen(true);
                  }}
                >
                  <Plus size={16} /> Add an expense
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={busy}
                  onClick={() => void loadDemoStatement()}
                >
                  Try sample statement
                </button>
              </div>
              <p className="hero-sub">
                CSV, Excel or PDF statement · synthetic demo data · no account
                needed
              </p>
            </div>
            <ol className="welcome-steps">
              {(
                [
                  [
                    "1",
                    "Add",
                    "Import a CSV, Excel or PDF statement — or type / speak one expense.",
                  ],
                  [
                    "2",
                    "Review",
                    "Check categories, skipped lines and the balance check before saving.",
                  ],
                  [
                    "3",
                    "Insights",
                    "Top categories, repeated merchants, month-over-month change and unusual payments.",
                  ],
                  [
                    "4",
                    "Save more",
                    "Set a goal, test a 10% cut and ask Undiyal — in English or Tamil.",
                  ],
                ] as const
              ).map(([n, title, body]) => (
                <li key={n} className="welcome-step">
                  <span className="welcome-step-num mono">{n}</span>
                  <div>
                    <strong>{title}</strong>
                    <small>{body}</small>
                  </div>
                </li>
              ))}
            </ol>
            <div className="welcome-foot">
              <a href="/private/index.html" target="_blank" rel="noreferrer">
                Open private session · Review one statement without saving
                anything
              </a>
            </div>
          </section>
        ) : (
          <>
            {merchantPanel(rows, true)}

            {section === "overview" ? (
              <section aria-label="Overview" className="section-stack">
                <HeroBentoRow
                  rows={rows.filter(r=>(filterAccount==="all"||(r.accountId||"default")===filterAccount)&&(!filterFrom||r.date>=filterFrom)&&(!filterTo||r.date<=filterTo))}
                  summary={summary}
                  overallBudget={overallBudget}
                  selectedMonth={selectedMonth}
                  todayISO={todayIST()}
                />
                <div className="bento-grid-12">
                  <DailyBurnChart
                    rows={filteredRows}
                    selectedMonth={selectedMonth}
                    dailyLimitPaise={dailyLimitPaise}
                  />
                  <CategoryCapsCard categoryTotals={categoryTotals} budgets={budgets} />
                </div>
                <div className="inline-row">
                  <button type="button" onClick={() => setSection("insights")}>
                    See insights &amp; ways to save <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setSection("transactions")}
                  >
                    View transactions
                  </button>
                </div>
              </section>
            ) : null}

            {section === "insights" ? (
              <>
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
                {insightsData && <SpendingReview data={insightsData} month={selectedMonth} months={rows.map(r=>r.date.slice(0,7))} types={types} options={allCategories} jump={m=>{setSelectedMonth(m);setFilterFrom(m+"-01");setFilterTo(monthEnd(m))}} save={(name,kind)=>work(async()=>{applyBatch(await api("category-types",JSON.stringify({name,kind})));notify("Saved category: "+name)})}/>}
                {insightsData && <SavingsCoach key={[filterAccount,filterFrom,filterTo].join("|")} api={api} data={insightsData} scope={filterAccount} account={accounts.find(a=>a.id===filterAccount)?.name||"All accounts"} pct={savingPct} rate={setSavingPct}/>}
              </>
            ) : null}

            {section === "transactions" ? (
              <section aria-label="Transactions" className="bento-grid-12">
          <div className="bento-card col-8">
            <div className="bento-card-header">
              <h3 className="bento-card-title">
                Your Transactions ({sorted.length})
              </h3>
              <div className="inline-row">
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
              <>
                {/* Desktop Table */}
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
                      {sorted.map((r, i) => (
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

                {/* Mobile Tap-Friendly Cards */}
                <div className="ledger-mobile-list">
                  {sorted.map((r, i) => (
                    <div className="tx-card" key={r.id || i}>
                      <div>
                        <div style={{ fontWeight: 600 }} title={r.originalNarration||r.item}>{merchantTitle(r)}</div>
                        <small style={{ color: "var(--ink-muted)" }}>
                          {r.category} · {r.date}
                        </small>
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
              </>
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
                        applyBatch(
                          await api(
                            "expenses/update",
                            JSON.stringify({
                              ...editingRow,
                              learnRule: learnRuleOnEdit,
                            }),
                          ),
                        );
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

          <UpcomingBillsCard
            bills={bills}
            onAddBill={(title, paise, dueDate) =>
              saveBills([
                ...bills,
                {
                  id: "b_" + Date.now(),
                  title,
                  category: "Bills",
                  paise,
                  dueDate,
                },
              ])
            }
            onMarkPaid={(bill) =>
              work(async () => {
                const b = await api(
                  "expenses",
                  JSON.stringify({
                    expenses: [
                      {
                        accountId:
                          filterAccount === "all" ? "default" : filterAccount,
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
                  bills.map((x) =>
                    x.id === bill.id ? { ...x, paid: true } : x,
                  ),
                );
                notify(`Marked "${bill.title}" paid and saved to ledger.`);
              })
            }
          />
              </section>
            ) : null}

            {section === "insights" ? (
              <>
                {/* Insights & Trends Row */}
                {insightsData ? (
          <InsightsCard
            insightsData={insightsData}
            insightBullets={insightBullets}
            insightMode={insightMode}
            insightConsent={insightConsent}
            insightLang={insightLang}
            busy={busy}
            aiCatPreview={aiCatPreview}
            aiCatChecked={aiCatChecked}
            savedAiDrafts={savedAiDrafts}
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
            onChangeSavedAiDraftCategory={(idx, cat) =>
              setSavedAiDrafts((old) =>
                old.map((x, j) => (j === idx ? { ...x, category: cat } : x)),
              )
            }
            onConfirmSavedAiDrafts={() =>
              work(async () => {
                let latest: Batch | null = null;
                for (const sr of savedAiDrafts) {
                  latest = await api(
                    "expenses/update",
                    JSON.stringify({ ...sr, learnRule: false }),
                  );
                }
                if (latest) applyBatch(latest);
                setSavedAiDrafts([]);
                notify("Confirmed category updates saved.");
              })
            }
            onDiscardSavedAiDrafts={() => setSavedAiDrafts([])}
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
      <nav className="mobile-bottom-bar" aria-label="Mobile navigation">
        <div className="mobile-nav-group">
          <button
            type="button"
            className="mobile-nav-btn"
            aria-pressed={section === "overview"}
            onClick={() => setSection("overview")}
          >
            <LayoutGrid size={18} />
            Overview
          </button>
          <button
            type="button"
            className="mobile-nav-btn"
            aria-pressed={section === "insights"}
            onClick={() => setSection("insights")}
          >
            <BarChart3 size={18} />
            Insights
          </button>
        </div>
        <button
          type="button"
          className="mobile-fab"
          aria-label="Add Expense"
          onClick={() => setQuickAddOpen(true)}
        >
          <Plus size={22} />
        </button>
        <div className="mobile-nav-group">
          <button
            type="button"
            className="mobile-nav-btn"
            aria-pressed={section === "transactions"}
            onClick={() => setSection("transactions")}
          >
            <List size={18} />
            Transactions
          </button>
          <button
            type="button"
            className="mobile-nav-btn"
            onClick={() => setShowTools(true)}
          >
            <SlidersHorizontal size={18} />
            Tools
          </button>
        </div>
      </nav>
      ) : null}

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
            setSection("insights");
            setVoiceRequest((n) => n + 1);
          }}
        >
          {recording ? <Square size={17} /> : <Mic size={17} />}
          <span>{recording ? "Stop" : voiceBusy ? "Working…" : "Talk"}</span>
        </button>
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
                      ["text", "Sarvam Text", Type],
                      ["voice", "Sarvam Voice", Mic],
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

                <div className="inline-row">
                  <label className="check-lbl">
                    Account:
                    <select
                      aria-label="Entry account"
                      value={entryAccountId}
                      onChange={(e) => setEntryAccountId(e.target.value)}
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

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
                        notify("Expense saved.");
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
                    <textarea
                      aria-label="Expense description"
                      placeholder="Chai ₹20, petrol ₹500 aur lunch ₹180"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={busy || !text.trim()}
                      onClick={() =>
                        work(async () =>
                          preview(await api("text", JSON.stringify({ text }))),
                        )
                      }
                    >
                      Preview expenses <ArrowRight size={16} />
                    </button>
                  </div>
                ) : quickMode === "voice" ? (
                  <div className="stack" style={{ textAlign: "center", padding: "18px 0" }}>
                    <AudioLines size={32} style={{ margin: "auto" }} />
                    <p className="hero-sub">
                      {recording
                        ? "Listening… Tap Stop when finished."
                        : "Speak in English, Hindi, or Tamil (up to 25s)."}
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
                    <div className="inline-row">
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
                    <input
                      disabled={busy}
                      aria-label="Bank statement"
                      type="file"
                      multiple
                      accept=".csv,.pdf,.xlsx,.xls,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => {
                        const fl = e.target.files;
                        if (fl && fl.length > 0) {
                          void work(async () => handleFiles(fl));
                        }
                        e.target.value = "";
                      }}
                    />
                    {pendingPdf ? (
                      <form
                        className="card-sub stack"
                        autoComplete="on"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void work(async () => {
                            const pw = pdfPassword;
                            const f = pendingPdf.file;
                            setPdfPassword("");
                            setShowPdfPass(false);
                            setPendingPdf(null);
                            await processOneFile(f, pw);
                          });
                        }}
                      >
                        <small>{pendingPdf.msg}</small>
                        <input
                          type="text"
                          name="username"
                          autoComplete="username"
                          value={pendingPdf.file.name}
                          readOnly
                          className="sr-only"
                          style={{ display: "none" }}
                        />
                        <div className="inline-row">
                          <input
                            type={showPdfPass ? "text" : "password"}
                            name="password"
                            autoComplete="current-password"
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
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={!pdfPassword}
                            onClick={() =>
                              void navigator.clipboard?.writeText(pdfPassword)
                            }
                          >
                            Copy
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
                {importInfo && merchantPanel(draft.filter((_,i)=>!duplicateSet.has(i)),false)}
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
                    onClick={() => work(() => openAiCategorizePreview("draft"))}
                  >
                    Ask Sarvam AI to categorize unresolved
                  </button>
                </div>

                {aiCatPreview && aiCatPreview.target === "draft" ? (
                  <div className="card-sub stack">
                    <b>Sarvam 105B Consent Preview</b>
                    <small>
                      Only deduplicated, non-personal merchant hints will be sent.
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
                        onClick={() => work(sendAiCategorize)}
                      >
                        Send to Sarvam 105B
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

                <div style={{ maxHeight: 280, overflowY: "auto" }}>
                  {draft.map((r, i) => (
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
                      <button type="button" title="Send category audio to Sarvam" onClick={()=>recording?recorder.current?.stop():work(()=>startVoice(category=>{setAiCatPreview(null);setDraft(old=>old.map(x=>x===r?{...x,category,learnCategory:true,needsReview:false}:x))}))}>{recording?"Stop":"Speak category"}</button>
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
                  ))}
                </div>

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
                        if (rows.length === 0) setSection("insights");
                        notify("Saved to your local ledger.");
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
        reviewGroups={reviewGroups}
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
      />
    </>
  );
}
