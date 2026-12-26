package main

import (
	"bytes"
	"net/http/httptest"
	"os"
	"testing"
)

// The demo button loads samples/demo-statement.csv. Keep that synthetic file
// balanced across four months and rich enough to trigger recurring and unusual
// payment signals in December.
func TestDemoStatementIsFourMonthsAndVerified(t *testing.T) {
	data, err := os.ReadFile("../samples/demo-statement.csv")
	if err != nil {
		t.Fatal(err)
	}
	b, err := statement(httptest.NewRequest("POST", "/?accountId=default", bytes.NewReader(data)))
	if err != nil {
		t.Fatal(err)
	}
	if b.BalanceCheck == nil || b.BalanceCheck.Status != "verified" {
		t.Fatalf("expected verified balance check, got %+v", b.BalanceCheck)
	}
	if b.BalanceCheck.OpeningPaise != 2000000 || b.BalanceCheck.ClosingPaise != 7061300 || b.BalanceCheck.DifferencePaise != 0 {
		t.Fatalf("unexpected balance check: %+v", b.BalanceCheck)
	}

	months := map[string]bool{}
	for _, e := range append(append([]Expense{}, b.Expenses...), b.Credits...) {
		if len(e.Date) >= 7 {
			months[e.Date[:7]] = true
		}
	}
	for _, m := range []string{"2026-09", "2026-10", "2026-11", "2026-12"} {
		if !months[m] {
			t.Fatalf("demo statement is missing %s", m)
		}
	}

	ins := computeInsights(b.Expenses, nil, "default", "2026-12-01", "2026-12-31")
	recurring := map[int64]Pattern{}
	for _, p := range ins.Recurring {
		recurring[p.Amount] = p
	}
	if p, ok := recurring[850000]; !ok || p.Count != 4 {
		t.Fatalf("expected 4-month recurring EMI, got %+v", ins.Recurring)
	}
	unusual := map[int64]Pattern{}
	for _, p := range ins.Alerts {
		unusual[p.Amount] = p
	}
	if p, ok := unusual[249900]; !ok || p.Baseline != 69900 || p.Count != 3 {
		t.Fatalf("expected Dec Amazon purchase above 3x median, got %+v", ins.Alerts)
	}
	if _, ok := unusual[189900]; ok {
		t.Fatalf("second Dec Amazon purchase should stay below the anomaly threshold: %+v", ins.Alerts)
	}
}
