package main

import (
	"testing"
)

func TestPhase2SummaryAndAcceptanceNumbers(t *testing.T) {
	accounts := []Account{
		{ID: "acct_a", Name: "Account A", OpeningPaise: 100000, HasOpening: true},
		{ID: "acct_b", Name: "Account B", HasOpening: false},
	}
	expenses := []Expense{
		{ID: "tx1", AccountID: "acct_a", Date: "2026-12-25", Item: "Tea", Category: "Food", Direction: "debit", Paise: 2000, Reference: "UTR1"},
		{ID: "tx2", AccountID: "acct_a", Date: "2026-12-25", Item: "Groceries", Category: "Groceries", Direction: "debit", Paise: 50000, Reference: "UTR2"},
		{ID: "tx3", AccountID: "acct_a", Date: "2026-12-25", Item: "Self transfer", Category: "Self transfer", Direction: "debit", Paise: 10000},
		{ID: "tx4", AccountID: "acct_a", Date: "2026-12-25", Item: "Salary", Category: "Income", Direction: "credit", Paise: 100000},
		{ID: "tx5", AccountID: "acct_a", Date: "2026-12-25", Item: "Groceries Refund", Category: "Refund", Direction: "credit", Paise: 5000, Reference: "UTR2"},
		// Account B should be excluded when filtering Account A
		{ID: "tx6", AccountID: "acct_b", Date: "2026-12-25", Item: "Coffee", Category: "Food", Direction: "debit", Paise: 5000},
	}

	s := computeSummary(expenses, accounts, "acct_a", "2026-12-01", "2026-12-31")
	if !s.HasOpening || s.OpeningPaise != 100000 || s.ClosingPaise != 143000 {
		t.Fatalf("balance mismatch: %+v", s)
	}
	if s.GrossDebitsPaise != 62000 || s.ExcludedDebitsPaise != 10000 || s.EligibleDebitsPaise != 52000 || s.RefundsPaise != 5000 || s.NetSpendPaise != 47000 {
		t.Fatalf("spending mismatch: %+v", s)
	}
	if len(s.UncertainRefundIDs) != 0 {
		t.Fatalf("expected unambiguous refund match by reference, got uncertain: %v", s.UncertainRefundIDs)
	}

	// Missing opening balance on Account B must report HasOpening=false
	sb := computeSummary(expenses, accounts, "acct_b", "", "")
	if sb.HasOpening {
		t.Fatalf("expected HasOpening=false for Account B")
	}
}

func TestPhase2UncertainRefundAndReconcileCSV(t *testing.T) {
	accounts := []Account{{ID: "acct_a", Name: "Account A"}}
	expenses := []Expense{
		{ID: "d1", AccountID: "acct_a", Date: "2026-12-01", Item: "Tea", Category: "Food", Direction: "debit", Paise: 2050},
		{ID: "d2", AccountID: "acct_a", Date: "2026-12-01", Item: "Tea", Category: "Food", Direction: "debit", Paise: 2050},
		{ID: "d3", AccountID: "acct_a", Date: "2026-12-02", Item: "Transfer", Category: "Self transfer", Direction: "debit", Paise: 10000},
		{ID: "c1", AccountID: "acct_a", Date: "2026-12-01", Item: "Tea", Category: "Refund", Direction: "credit", Paise: 1000},
	}

	s := computeSummary(expenses, accounts, "acct_a", "", "")
	if len(s.UncertainRefundIDs) != 1 || s.UncertainRefundIDs[0] != "c1" {
		t.Fatalf("expected uncertain refund c1 when 2 identical Tea debits exist, got %+v", s.UncertainRefundIDs)
	}

	csvData := "Date,Item,Amount,Category\n2026-12-01,Tea,-20.50,Food\n2026-12-01,Tea,10,Refund\n2026-12-02,Transfer,-100,Self transfer\n2026-12-03,Bus,-30.00,Travel\n"
	res, err := reconcileCSV(csvData, expenses, accounts, "acct_a", "2026-12-01", "2026-12-31")
	if err != nil {
		t.Fatal(err)
	}
	if res.MatchedCount != 1 || len(res.Ambiguous) != 1 || len(res.OnlyInKanakku) != 1 {
		t.Fatalf("unexpected reconcile result: %+v", res)
	}
	if res.KanakkuExcludedPaise != 10000 || res.KanakkuDebitsPaise != 5050 || res.KanakkuNetPaise != 4050 {
		t.Fatalf("kanakku totals mismatch: %+v", res)
	}
	// Undiyal has 2 Tea (4100) vs Kanakku 1 Tea (2050) + 1 Bus (3000) = 5050 => diff = 4100 - 5050 = -950
	if res.DebitDifferencePaise != -950 {
		t.Fatalf("expected DebitDifferencePaise=-950, got %d", res.DebitDifferencePaise)
	}
}
