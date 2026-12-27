import type { Setup } from "../setup";
import type {
  AccountInfo,
  DuplicateCandidate,
  ExpenseRow,
  PdfParseResult,
  StatementPayload,
} from "../input";

export type {
  AccountInfo,
  DuplicateCandidate,
  ExpenseRow,
  PdfParseResult,
  StatementPayload,
};

export type Row = ExpenseRow;

export type SkippedRow = {
  row: number;
  raw?: string;
  reason: string;
};

export type BalanceCheck = {
  status: "verified" | "mismatch" | "missing";
  openingPaise?: number;
  closingPaise?: number;
  computedClosingPaise?: number;
  differencePaise?: number;
};

export type CategoryRule = {
  id: string;
  payee: string;
  memo?: string;
  category: string;
};

export type MerchantUndoRow = {
  id: string;
  category: string;
  needsReview: boolean;
};

export type MerchantUndo = {
  label?: string;
  rows?: MerchantUndoRow[];
  rules?: CategoryRule[];
};

export type BankAlert = {
  id: string;
  accountId: string;
  date: string;
  item: string;
  direction: string;
  paise: number;
  utr?: string;
  rawText: string;
  matchedTxId?: string;
};

export type SummaryResult = {
  accountId: string;
  hasOpening: boolean;
  openingPaise: number;
  closingPaise: number;
  grossDebitsPaise: number;
  excludedDebitsPaise: number;
  eligibleDebitsPaise: number;
  totalCreditsPaise: number;
  refundsPaise: number;
  netSpendPaise: number;
  cashOutflowPaise?: number;
  cashInflowPaise?: number;
  transferPaise?: number;
  investmentPaise?: number;
  cashWithdrawalPaise?: number;
  cardSettlementPaise?: number;
  otherMovementPaise?: number;
  uncertainRefundIds?: string[];
  unmatchedSettlementIds?: string[];
  unmatchedTransferIds?: string[];
};

export type TallyResponse = {
  summary: SummaryResult;
  matchedCount: number;
  kanakkuExcludedPaise: number;
  kanakkuDebitsPaise: number;
  kanakkuRefundsPaise: number;
  kanakkuNetPaise: number;
  debitDifferencePaise: number;
  netDifferencePaise: number;
  onlyInKanakku?: { row?: number; date: string; item: string; paise: number }[];
  onlyInUndiyal?: { id?: string; date: string; item: string; paise: number }[];
  ambiguous?: { date: string; item: string; paise: number }[];
  repeated?: { date: string; item: string; paise: number }[];
};

export type Batch = {
  setup?: Setup;
  categoryTypes?: Record<string,string>;
  expenses: Row[];
  credits?: Row[];
  trash?: Row[];
  accounts?: AccountInfo[];
  budgets?: Record<string, number>;
  rules?: CategoryRule[];
  alerts?: BankAlert[];
  transcript?: string;
  skipped?: number;
  duplicatesSkipped?: number;
  skippedRows?: SkippedRow[];
  warnings?: string[];
  canUndo?: boolean;
  undoEditedSince?: boolean;
  undoLabel?: string;
  lastMerchantUndo?: MerchantUndo;
  ambiguousDates?: boolean;
  balanceCheck?: BalanceCheck;
  sheets?: string[];
  selectedSheet?: string;
  hiddenSheets?: string[];
};

export type ImportInfo = {
  skipped: number;
  skippedRows: SkippedRow[];
  omitted: number;
  omittedRows: string[];
  warnings: string[];
  ambiguousDates?: boolean;
  balanceCheck?: BalanceCheck;
  sheets?: string[];
  selectedSheet?: string;
  hiddenSheets?: string[];
};

export type AiCategorizeCandidate = {
  hintId: string;
  hint: string;
  tempIds: string[];
};

export type AiCategorizePreview = {
  target: "draft" | "saved";
  candidates: AiCategorizeCandidate[];
  skippedUnsafeCount: number;
  cappedCount: number;
};

type Pattern = {label:string;amount:number;baseline:number;count:number;date:string};
export type InsightsData = {
 recurring?:Pattern[];alerts?:Pattern[];opportunities?:{category:string;paise:number}[];
  summary: SummaryResult;
  topCategories: { category: string; paise: number; percent: number }[];
  repeatedMerchants: { merchant: string; count: number; paise: number }[];
  previousComparison: {
    hasPrevious: boolean;
    previousNetPaise?: number;
    changePercent?: number;
  };
  uncategorizedCount: number;
  totalEligibleCount: number;
  coveragePercent: number;
  savingsScenario?: {
    category: string;
    reducePct: number;
    savingsPaise: number;
  };
};

export type ToolTab =
  | "setup"
  | "accounts"
  | "budgets"
  | "learning"
  | "review"
  | "alerts"
  | "tally"
  | "trash"
  | "security";

export type FilterPeriod = "month" | "last_month" | "7d" | "all" | "custom";

export type ReviewGroup = {
  payee: string;
  memo: string;
  rows: Row[];
};

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(paise: number): string {
  return inrFormatter.format(paise / 100);
}
