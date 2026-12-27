// Pure merchant-review domain helpers for Phase 2 merchant_intelligence.
// Dependency-free (type-only import) so it runs directly under
// `node --experimental-strip-types --test app/merchantIntelligence.test.ts`.
import type { ExpenseRow } from "./input";

export type MerchantRationaleKind = "upi" | "name" | "card" | "exact" | "other";

export type MerchantRationale = {
  kind: MerchantRationaleKind;
  identity: string;
  text: string;
};

export type MerchantReviewGroup = {
  key: string;
  title: string;
  accountName: string;
  rows: ExpenseRow[];
  totalPaise: number;
  count: number;
  rationale: MerchantRationale;
  suggestion?: string;
  aliases: string[];
};

export type MerchantReviewOptions = {
  title: (row: ExpenseRow) => string;
  accountName: (row: ExpenseRow) => string;
  suggestions?: ReadonlyMap<string, string>;
};

export type MerchantExclusion =
  | ReadonlySet<string>
  | Readonly<Record<string, boolean | undefined>>;
export type MerchantExclusionPredicate = (
  row: ExpenseRow,
  index: number,
  key: string,
) => boolean;

const MAX_ALIASES = 4;
const UPI_HANDLE_RE = /[a-z0-9._-]+@[a-z0-9]+/i;

const EXACT_RATIONALE =
  "Matched by full normalized narration on this account; no reliable alias was found.";
const OTHER_RATIONALE =
  "Matched by normalized merchant identity on this account.";

function collapseWhitespace(value: string): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

// Rationale text is plain text only: strip markup-like tags and stray angle
// brackets from key data so the returned string can never render as HTML.
function plainFragment(value: string): string {
  return collapseWhitespace(
    String(value ?? "")
      .replace(/<[^>]*>/g, "")
      .replace(/[<>]/g, ""),
  );
}

export function isReviewableMerchantRow(row: ExpenseRow): boolean {
  if (!row || row.deletedAt) return false;
  if (
    typeof row.direction === "string" &&
    row.direction.trim().toLowerCase() === "credit"
  ) {
    return false;
  }
  if (typeof row.merchantKey !== "string" || row.merchantKey.trim() === "") {
    return false;
  }
  const category =
    typeof row.category === "string" ? row.category.trim().toLowerCase() : "";
  return Boolean(row.needsReview) || category === "other";
}

// Backend keys look like `account:<acct>|upi:<handle>`, `...|name:<name>`,
// `...|card:<vendor>` or `...|exact:<raw>`. Old/synthetic keys (no account
// prefix or an unknown prefix such as `vendor:`) fall back to a generic reason.
function splitIdentity(key: string): string {
  const trimmed = String(key ?? "").trim();
  const pipe = trimmed.indexOf("|");
  if (pipe >= 0 && /^account:/i.test(trimmed.slice(0, pipe).trim())) {
    return trimmed.slice(pipe + 1).trim();
  }
  return trimmed;
}

function parseMerchantIdentity(key: string): {
  kind: MerchantRationaleKind;
  identity: string;
} {
  const tail = splitIdentity(key);
  if (!tail) return { kind: "other", identity: "" };
  const colon = tail.indexOf(":");
  if (colon < 0) {
    return { kind: "other", identity: collapseWhitespace(tail) };
  }
  const prefix = tail.slice(0, colon).trim().toLowerCase();
  const value = collapseWhitespace(tail.slice(colon + 1));
  if (!value) {
    return { kind: "other", identity: collapseWhitespace(tail) };
  }
  if (
    prefix === "upi" ||
    prefix === "name" ||
    prefix === "card" ||
    prefix === "exact"
  ) {
    return { kind: prefix, identity: value };
  }
  return { kind: "other", identity: collapseWhitespace(tail) };
}

export function merchantRationale(key: string): MerchantRationale {
  const { kind, identity } = parseMerchantIdentity(key);
  const shown = plainFragment(identity);
  if (!shown && kind !== "exact") {
    return { kind: "other", identity, text: OTHER_RATIONALE };
  }
  switch (kind) {
    case "upi":
      return {
        kind,
        identity,
        text: `Matched by UPI ID “${shown}” on this account. Reference numbers and formatting are ignored.`,
      };
    case "name":
      return {
        kind,
        identity,
        text: `Matched by full normalized payee name “${shown}” on this account. Casing and spacing are ignored.`,
      };
    case "card":
      return {
        kind,
        identity,
        text: `Matched by card merchant descriptor “${shown}”.`,
      };
    case "exact":
      return { kind, identity, text: EXACT_RATIONALE };
    default:
      return { kind: "other", identity, text: OTHER_RATIONALE };
  }
}

function normalizeAlias(value: string | undefined): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// One display variant per row: the UPI handle when the narration carries one,
// otherwise the normalized payee, otherwise the normalized title/item.
function rowAlias(
  row: ExpenseRow,
  title: (row: ExpenseRow) => string,
): string {
  const narration =
    typeof row.originalNarration === "string" ? row.originalNarration : "";
  const handle = UPI_HANDLE_RE.exec(narration);
  if (handle) return normalizeAlias(handle[0]);
  if (typeof row.payee === "string" && row.payee.trim() !== "") {
    return normalizeAlias(row.payee);
  }
  const fallback = title(row);
  if (typeof fallback === "string" && fallback.trim() !== "") {
    return normalizeAlias(fallback);
  }
  return normalizeAlias(row.item);
}

type MutableGroup = {
  key: string;
  title: string;
  accountName: string;
  rows: ExpenseRow[];
  totalPaise: number;
};

function compareGroups(a: MerchantReviewGroup, b: MerchantReviewGroup): number {
  if (a.totalPaise !== b.totalPaise) return b.totalPaise - a.totalPaise;
  if (a.count !== b.count) return b.count - a.count;
  const byTitle = a.title.localeCompare(b.title);
  if (byTitle !== 0) return byTitle;
  return a.key.localeCompare(b.key);
}

export function groupMerchantReview(
  rows: ExpenseRow[],
  opts: MerchantReviewOptions,
): MerchantReviewGroup[] {
  const buckets = new Map<string, MutableGroup>();
  for (const row of rows || []) {
    if (!isReviewableMerchantRow(row)) continue;
    // Group by the exact merchantKey; never row.id (draft rows may lack ids
    // and legitimate identical payments must both stay in the group).
    const key = row.merchantKey as string;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        title: String(opts.title(row) ?? ""),
        accountName: String(opts.accountName(row) ?? ""),
        rows: [],
        totalPaise: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.rows.push(row);
    const paise = Number(row.paise);
    if (Number.isFinite(paise)) bucket.totalPaise += paise;
  }

  const suggestions = opts.suggestions;
  const groups: MerchantReviewGroup[] = [];
  for (const bucket of buckets.values()) {
    const aliases: string[] = [];
    const seenAliases = new Set<string>();
    for (const row of bucket.rows) {
      const alias = rowAlias(row, opts.title);
      if (!alias || seenAliases.has(alias)) continue;
      seenAliases.add(alias);
      aliases.push(alias);
      if (aliases.length >= MAX_ALIASES) break;
    }
    const group: MerchantReviewGroup = {
      key: bucket.key,
      title: bucket.title,
      accountName: bucket.accountName,
      rows: bucket.rows,
      totalPaise: bucket.totalPaise,
      count: bucket.rows.length,
      rationale: merchantRationale(bucket.key),
      aliases,
    };
    if (suggestions && suggestions.has(bucket.key)) {
      const suggestion = suggestions.get(bucket.key);
      if (suggestion !== undefined) group.suggestion = suggestion;
    }
    groups.push(group);
  }
  groups.sort(compareGroups);
  return groups;
}

export function rowSelectionKey(row: ExpenseRow, index: number): string {
  return typeof row.id === "string" && row.id.trim() !== ""
    ? row.id
    : `row:${index}`;
}

function isExcludedBy(
  excluded: MerchantExclusion | MerchantExclusionPredicate | undefined,
  row: ExpenseRow,
  index: number,
): boolean {
  if (!excluded) return false;
  const key = rowSelectionKey(row, index);
  if (typeof excluded === "function") return Boolean(excluded(row, index, key));
  if (typeof (excluded as ReadonlySet<string>).has === "function") {
    return (excluded as ReadonlySet<string>).has(key);
  }
  const record = excluded as Readonly<Record<string, boolean | undefined>>;
  return (
    Object.prototype.hasOwnProperty.call(record, key) && record[key] === true
  );
}

export function includedRows(
  rows: ExpenseRow[],
  isExcluded?: MerchantExclusion | MerchantExclusionPredicate,
): ExpenseRow[] {
  return (rows || []).filter(
    (row, index) => !isExcludedBy(isExcluded, row, index),
  );
}

export function selectedRowsForGroup(
  group: MerchantReviewGroup,
  excluded?: MerchantExclusion | MerchantExclusionPredicate,
): ExpenseRow[] {
  return includedRows(group.rows, excluded);
}
