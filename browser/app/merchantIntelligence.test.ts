import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ExpenseRow } from "./input.ts";
import {
  groupMerchantReview,
  includedRows,
  isReviewableMerchantRow,
  merchantRationale,
  rowSelectionKey,
  selectedRowsForGroup,
  type MerchantReviewGroup,
  type MerchantReviewOptions,
} from "./merchantIntelligence.ts";

function row(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
  return {
    date: "2026-12-01",
    item: "Corner Basket",
    category: "Other",
    direction: "debit",
    paise: 10000,
    needsReview: true,
    merchantKey: "account:bank|upi:cornerbasket@demo",
    ...overrides,
  };
}

const opts: MerchantReviewOptions = {
  title: (r) => (r.payee || r.item || "").trim(),
  accountName: (r) =>
    ({
      bank: "HDFC Bank",
      card: "ICICI Card",
    })[r.accountId || "default"] || "Default account",
};

describe("isReviewableMerchantRow", () => {
  it("accepts debit rows flagged for review or categorized as Other (any casing)", () => {
    assert.equal(isReviewableMerchantRow(row()), true);
    assert.equal(
      isReviewableMerchantRow(row({ needsReview: false, category: "Other" })),
      true,
    );
    assert.equal(
      isReviewableMerchantRow(row({ needsReview: false, category: " other " })),
      true,
    );
    assert.equal(
      isReviewableMerchantRow(
        row({ needsReview: true, category: "Food", direction: "debit" }),
      ),
      true,
    );
    assert.equal(
      isReviewableMerchantRow(row({ direction: undefined, needsReview: true })),
      true,
    );
  });

  it("excludes credits, deleted rows, non-review categories and missing keys", () => {
    assert.equal(
      isReviewableMerchantRow(row({ direction: "credit", needsReview: true })),
      false,
    );
    assert.equal(
      isReviewableMerchantRow(row({ direction: "CREDIT", needsReview: true })),
      false,
    );
    assert.equal(
      isReviewableMerchantRow(
        row({ deletedAt: "2026-12-02T00:00:00Z", needsReview: true }),
      ),
      false,
    );
    assert.equal(
      isReviewableMerchantRow(
        row({ category: "Other", deletedAt: "2026-12-02T00:00:00Z" }),
      ),
      false,
    );
    assert.equal(
      isReviewableMerchantRow(
        row({ category: "Food", needsReview: false }),
      ),
      false,
    );
    assert.equal(
      isReviewableMerchantRow(
        row({ category: "Groceries", needsReview: undefined }),
      ),
      false,
    );
    assert.equal(isReviewableMerchantRow(row({ merchantKey: undefined })), false);
    assert.equal(isReviewableMerchantRow(row({ merchantKey: "" })), false);
    assert.equal(isReviewableMerchantRow(row({ merchantKey: "   " })), false);
  });
});

describe("merchantRationale", () => {
  it("explains UPI handle grouping and ignored references/formatting", () => {
    assert.deepEqual(merchantRationale("account:bank|upi:cornerbasket"), {
      kind: "upi",
      identity: "cornerbasket",
      text: "Matched by UPI ID “cornerbasket” on this account. Reference numbers and formatting are ignored.",
    });
    assert.deepEqual(merchantRationale("account:bank|upi:cornerbasket@demo"), {
      kind: "upi",
      identity: "cornerbasket@demo",
      text: "Matched by UPI ID “cornerbasket@demo” on this account. Reference numbers and formatting are ignored.",
    });
  });

  it("explains full normalized payee name grouping and ignored casing/spacing", () => {
    assert.deepEqual(merchantRationale("account:bank|name:corner basket"), {
      kind: "name",
      identity: "corner basket",
      text: "Matched by full normalized payee name “corner basket” on this account. Casing and spacing are ignored.",
    });
    assert.deepEqual(
      merchantRationale("  account:bank|name:corner   basket  "),
      {
        kind: "name",
        identity: "corner basket",
        text: "Matched by full normalized payee name “corner basket” on this account. Casing and spacing are ignored.",
      },
    );
  });

  it("explains card descriptors and exact narration fallback", () => {
    assert.deepEqual(merchantRationale("account:card|card:swiggy"), {
      kind: "card",
      identity: "swiggy",
      text: "Matched by card merchant descriptor “swiggy”.",
    });
    assert.deepEqual(
      merchantRationale("account:bank|exact:upi/dr/123456/corner basket/payment"),
      {
        kind: "exact",
        identity: "upi/dr/123456/corner basket/payment",
        text: "Matched by full normalized narration on this account; no reliable alias was found.",
      },
    );
  });

  it("falls back safely for legacy/synthetic keys without emitting HTML", () => {
    const legacy = merchantRationale("account:bank|vendor:swiggy");
    assert.equal(legacy.kind, "other");
    assert.equal(
      legacy.text,
      "Matched by normalized merchant identity on this account.",
    );

    const synthetic = merchantRationale("Legacy Payee Key");
    assert.equal(synthetic.kind, "other");
    assert.equal(synthetic.identity, "Legacy Payee Key");
    assert.equal(
      synthetic.text,
      "Matched by normalized merchant identity on this account.",
    );

    for (const key of [
      "",
      "   ",
      "account:bank|upi:",
      "account:bank|exact:",
      "<i>synthetic</i>",
    ]) {
      const rationale = merchantRationale(key);
      assert.equal(rationale.kind, "other", key);
      assert.ok(!/[<>]/.test(rationale.text), `plain text for ${key}`);
      assert.equal(
        rationale.text,
        "Matched by normalized merchant identity on this account.",
      );
    }

    for (const [key, kind] of [
      ["account:bank|name:<b>Corner</b>", "name"],
      ["account:bank|card:<script>alert(1)</script>", "card"],
      ["account:bank|exact:<b>raw</b>", "exact"],
    ] as const) {
      const rationale = merchantRationale(key);
      assert.equal(rationale.kind, kind, key);
      assert.ok(!/[<>]/.test(rationale.text), `plain text for ${key}`);
      assert.ok(!/<[a-z/]/i.test(rationale.text), key);
    }
    assert.equal(
      merchantRationale("account:bank|name:<b>Corner</b>").text,
      "Matched by full normalized payee name “Corner” on this account. Casing and spacing are ignored.",
    );
  });
});

describe("groupMerchantReview", () => {
  it("filters non-reviewable rows and groups by the exact merchantKey", () => {
    const first = row({
      id: "a1",
      accountId: "bank",
      payee: "corner basket",
      paise: 25000,
    });
    const second = row({
      id: "a2",
      accountId: "card",
      payee: "CORNER BASKET",
      paise: 15000,
    });
    const legacy = row({
      id: "legacy-1",
      merchantKey: "account:bank|exact:corner basket",
      payee: "corner basket",
      paise: 7000,
    });
    const synthetic = row({
      id: "synthetic-1",
      merchantKey: "synthetic:corner basket",
      payee: "corner basket",
      paise: 3000,
    });
    const rows: ExpenseRow[] = [
      first,
      row({
        id: "credit-1",
        direction: "credit",
        merchantKey: "account:bank|upi:cornerbasket@demo",
        paise: 99999,
      }),
      row({
        id: "food-1",
        category: "Food",
        needsReview: false,
        merchantKey: "account:bank|name:corner basket",
        paise: 88888,
      }),
      row({
        id: "deleted-1",
        deletedAt: "2026-12-03T00:00:00Z",
        paise: 77777,
      }),
      row({ id: "no-key", merchantKey: "", paise: 66666 }),
      row({ id: "blank-key", merchantKey: "   ", paise: 66666 }),
      second,
      legacy,
      synthetic,
    ];

    const groups = groupMerchantReview(rows, opts);
    assert.equal(groups.length, 3);
    assert.deepEqual(
      groups.map((g) => g.key).sort(),
      [
        "account:bank|upi:cornerbasket@demo",
        "account:bank|exact:corner basket",
        "synthetic:corner basket",
      ].sort(),
    );

    const upi = groups.find(
      (g) => g.key === "account:bank|upi:cornerbasket@demo",
    ) as MerchantReviewGroup;
    assert.equal(upi.title, "corner basket");
    assert.equal(upi.accountName, "HDFC Bank"); // from the first row only
    assert.equal(upi.count, 2);
    assert.equal(upi.totalPaise, 40000);
    assert.equal(upi.rows.length, 2);
    assert.equal(upi.rows[0], first);
    assert.equal(upi.rows[1], second);
    assert.deepEqual(upi.rationale, merchantRationale(upi.key));
    assert.equal(upi.rationale.kind, "upi");

    const exact = groups.find(
      (g) => g.key === "account:bank|exact:corner basket",
    ) as MerchantReviewGroup;
    assert.equal(exact.count, 1);
    assert.equal(exact.totalPaise, 7000);
    assert.equal(exact.rationale.kind, "exact");

    const synth = groups.find(
      (g) => g.key === "synthetic:corner basket",
    ) as MerchantReviewGroup;
    assert.equal(synth.count, 1);
    assert.equal(synth.totalPaise, 3000);
    assert.equal(synth.rationale.kind, "other");
  });

  it("keeps legitimate identical draft rows without ids in the same group", () => {
    const draftA = row({
      date: "2026-12-05",
      item: "Tea Stall",
      payee: "tea stall",
      paise: 2000,
      merchantKey: "account:bank|name:tea stall",
    });
    const draftB = row({
      date: "2026-12-05",
      item: "Tea Stall",
      payee: "tea stall",
      paise: 2000,
      merchantKey: "account:bank|name:tea stall",
    });
    assert.equal(draftA.id, undefined);
    assert.equal(draftB.id, undefined);

    const groups = groupMerchantReview([draftA, draftB], opts);
    assert.equal(groups.length, 1);
    const group = groups[0];
    assert.equal(group.key, "account:bank|name:tea stall");
    assert.equal(group.count, 2);
    assert.equal(group.rows.length, 2);
    assert.equal(group.totalPaise, 4000);
    assert.equal(group.rows[0], draftA);
    assert.equal(group.rows[1], draftB);
  });

  it("sorts by total value, then count, then title, then key", () => {
    const make = (
      key: string,
      title: string,
      count: number,
      paise: number,
    ): ExpenseRow[] =>
      Array.from({ length: count }, (_, i) =>
        row({
          id: `${key}-${i}`,
          merchantKey: key,
          item: title,
          payee: title,
          paise,
        }),
      );

    // High-value 3-row group must beat a low-value 5-row group.
    const zebra = make("account:bank|name:zebra", "Zebra", 3, 50000); // 150000
    const beta = make("account:bank|name:beta", "Beta", 3, 20000); // 60000
    const alpha5 = make("account:bank|name:alpha", "Alpha", 5, 10000); // 50000
    const sameB = make("account:bank|upi:b", "Same", 2, 10000); // 20000, 2
    const sameA = make("account:bank|upi:a", "Same", 2, 10000); // 20000, 2
    const zeta = make("account:bank|upi:z", "Zeta", 2, 10000); // 20000, 2
    const alpha1 = make("account:bank|upi:alpha", "Alpha", 1, 20000); // 20000, 1

    const shuffled = [
      ...alpha5,
      ...zeta,
      ...alpha1,
      ...sameB,
      ...beta,
      ...sameA,
      ...zebra,
    ];
    const groups = groupMerchantReview(shuffled, opts);
    assert.deepEqual(
      groups.map((g) => g.key),
      [
        "account:bank|name:zebra",
        "account:bank|name:beta",
        "account:bank|name:alpha",
        "account:bank|upi:a",
        "account:bank|upi:b",
        "account:bank|upi:z",
        "account:bank|upi:alpha",
      ],
    );
    assert.deepEqual(
      groups.map((g) => [g.title, g.count, g.totalPaise]),
      [
        ["Zebra", 3, 150000],
        ["Beta", 3, 60000],
        ["Alpha", 5, 50000],
        ["Same", 2, 20000],
        ["Same", 2, 20000],
        ["Zeta", 2, 20000],
        ["Alpha", 1, 20000],
      ],
    );
  });

  it("builds unique, normalized, capped aliases and passes suggestions through", () => {
    const key = "account:bank|upi:cornerbasket@demo";
    const rows: ExpenseRow[] = [
      row({
        id: "u1",
        merchantKey: key,
        item: "Corner Basket",
        payee: "corner basket",
        originalNarration:
          "UPI/DR/123456/cornerbasket@demo/YESB/Payment to corner basket",
        paise: 1000,
      }),
      row({
        id: "u2",
        merchantKey: key,
        item: "Corner Basket",
        payee: "corner basket",
        originalNarration: "UPI/DR/999999/CORNERBASKET@DEMO",
        paise: 1000,
      }),
      row({
        id: "u3",
        merchantKey: key,
        item: "UPI Payment",
        payee: "",
        originalNarration: "UPI/DR/555555/other.payee@ybl/YESB",
        paise: 1000,
      }),
      row({
        id: "u4",
        merchantKey: key,
        item: "Corner Basket",
        payee: "  Corner   Basket  ",
        originalNarration: "NEFT TRANSFER",
        paise: 1000,
      }),
      row({
        id: "u5",
        merchantKey: key,
        item: "UPI Payment",
        payee: "",
        originalNarration: "POS 1234",
        paise: 1000,
      }),
      row({
        id: "u6",
        merchantKey: key,
        item: "Fifth Payee",
        payee: "Fifth Payee",
        originalNarration: "POS 5678",
        paise: 1000,
      }),
    ];
    const otherKey = "account:bank|name:no suggestion";
    const suggestions = new Map<string, string>([[key, "Groceries"]]);

    const groups = groupMerchantReview(
      [...rows, row({ id: "n1", merchantKey: otherKey, payee: "No Suggestion", item: "No Suggestion" })],
      { ...opts, suggestions },
    );

    const upi = groups.find((g) => g.key === key) as MerchantReviewGroup;
    assert.deepEqual(upi.aliases, [
      "cornerbasket@demo",
      "other.payee@ybl",
      "corner basket",
      "upi payment",
    ]);
    assert.equal(new Set(upi.aliases).size, 4);
    assert.equal(upi.aliases.length, 4);
    assert.equal(upi.suggestion, "Groceries");

    const plain = groups.find((g) => g.key === otherKey) as MerchantReviewGroup;
    assert.equal(plain.suggestion, undefined);
    assert.equal("suggestion" in plain, false);

    const noMap = groupMerchantReview(rows, opts);
    assert.equal(noMap[0].suggestion, undefined);
    assert.equal("suggestion" in noMap[0], false);

    const unrelatedMap = groupMerchantReview(rows, {
      ...opts,
      suggestions: new Map<string, string>([["some-other-key", "Food"]]),
    });
    assert.equal(unrelatedMap[0].suggestion, undefined);
    assert.equal("suggestion" in unrelatedMap[0], false);
  });

  it("dedupes aliases case-insensitively and keeps display variants distinct", () => {
    const key = "account:bank|name:corner basket";
    const rows = [
      row({ id: "v1", merchantKey: key, payee: "Corner Basket", item: "X" }),
      row({ id: "v2", merchantKey: key, payee: "corner   basket", item: "X" }),
      row({ id: "v3", merchantKey: key, payee: "CORNER BASKET", item: "X" }),
      row({ id: "v4", merchantKey: key, payee: "Corner Basket Pvt Ltd", item: "X" }),
    ];
    const groups = groupMerchantReview(rows, opts);
    assert.deepEqual(groups[0].aliases, [
      "corner basket",
      "corner basket pvt ltd",
    ]);
    assert.equal(groups[0].count, 4);
  });

  it("returns no groups when no rows need review", () => {
    const groups = groupMerchantReview(
      [
        row({ id: "credit", direction: "credit" }),
        row({ id: "food", category: "Food", needsReview: false }),
        row({ id: "deleted", deletedAt: "2026-12-02T00:00:00Z" }),
      ],
      opts,
    );
    assert.deepEqual(groups, []);
  });
});

describe("row selection with exceptions", () => {
  it("uses stable row keys and lets missing-id duplicates be excluded separately", () => {
    const key = "account:bank|upi:cornerbasket@demo";
    const firstNoId = row({ merchantKey: key, item: "Corner Basket", payee: "corner basket" });
    const secondNoId = row({ merchantKey: key, item: "Corner Basket", payee: "corner basket" });
    const saved = row({ id: "saved-1", merchantKey: key, item: "Corner Basket", payee: "corner basket" });
    const rows = [firstNoId, secondNoId, saved];

    assert.equal(rowSelectionKey(firstNoId, 0), "row:0");
    assert.equal(rowSelectionKey(secondNoId, 1), "row:1");
    assert.equal(rowSelectionKey(saved, 2), "saved-1");

    const group = groupMerchantReview(rows, opts)[0];
    assert.equal(group.count, 3);
    assert.deepEqual(
      selectedRowsForGroup(group),
      [firstNoId, secondNoId, saved],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, new Set(["row:0"])),
      [secondNoId, saved],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, { "row:1": true }),
      [firstNoId, saved],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, { "row:1": false }),
      [firstNoId, secondNoId, saved],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, new Set(["row:0", "row:1"])),
      [saved],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, { "saved-1": true, "row:0": true }),
      [secondNoId],
    );
  });

  it("supports predicate exceptions in includedRows without shifting indexes", () => {
    const a = row({ id: "a", payee: "A" });
    const missing = row({ payee: "Missing" });
    const c = row({ id: "c", payee: "C" });
    const rows = [a, missing, c];

    const seen: string[] = [];
    const included = includedRows(rows, (r, index, key) => {
      seen.push(`${index}:${key}:${r.payee}`);
      return key === "row:1";
    });
    assert.deepEqual(included, [a, c]);
    assert.deepEqual(seen, [
      "0:a:A",
      "1:row:1:Missing",
      "2:c:C",
    ]);
    assert.deepEqual(
      includedRows(rows, new Set(["a", "c"])),
      [missing],
    );
    assert.deepEqual(includedRows(rows), rows);
    assert.deepEqual(includedRows(rows, {}), rows);
  });

  it("does not treat inherited object properties as exclusions", () => {
    const toStringRow = row({ id: "toString", payee: "Prototype" });
    const constructorRow = row({ id: "constructor", payee: "Ctor" });
    const group = groupMerchantReview([toStringRow, constructorRow], opts)[0];

    assert.deepEqual(
      selectedRowsForGroup(group, {}),
      [toStringRow, constructorRow],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, { toString: true } as Record<string, boolean>),
      [constructorRow],
    );
    assert.deepEqual(
      selectedRowsForGroup(group, new Set(["constructor"])),
      [toStringRow],
    );
  });
});
