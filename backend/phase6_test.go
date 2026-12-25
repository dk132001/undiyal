package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPhase6BudgetAndAlertMatchOnce(t *testing.T) {
	t.Chdir(t.TempDir())

	// Budget set to ₹450 (45000 paise) and disabled with 0
	b, err := saveBudget(httptest.NewRequest("POST", "/", strings.NewReader(`{"key":"overall","paise":45000}`)))
	if err != nil || b.Budgets["overall"] != 45000 {
		t.Fatalf("budget set failed: %+v err=%v", b.Budgets, err)
	}

	// Parse alert locally
	alrt, err := parseBankAlertText("Rs. 500.00 debited from A/c XX1234 on 25-12-2026 to Groceries UTR 998877665544", "default")
	if err != nil || alrt.Paise != 50000 || alrt.UTR != "998877665544" || alrt.Direction != "debit" || alrt.Date != "2026-12-25" {
		t.Fatalf("unexpected parsed alert: %+v err=%v", alrt, err)
	}
	alrtBytes, _ := json.Marshal(alrt)
	if _, err := saveAlert(httptest.NewRequest("POST", "/", strings.NewReader(string(alrtBytes)))); err != nil {
		t.Fatal(err)
	}

	// Add two identical-amount statement transactions, only one with matching UTR
	if _, err := save(httptest.NewRequest("POST", "/", strings.NewReader(`{"expenses":[{"item":"Groceries","category":"Groceries","date":"2026-12-25","paise":50000,"reference":"998877665544"},{"item":"Groceries 2","category":"Groceries","date":"2026-12-25","paise":50000,"reference":"111111111111"}]}`))); err != nil {
		t.Fatal(err)
	}

	// Match alerts twice: must match only once to the matching UTR tx
	b, err = matchAlerts(httptest.NewRequest("POST", "/", nil))
	if err != nil {
		t.Fatal(err)
	}
	if b.Alerts[0].MatchedTx == "" {
		t.Fatal("expected alert to match")
	}
	firstMatch := b.Alerts[0].MatchedTx
	b, err = matchAlerts(httptest.NewRequest("POST", "/", nil))
	if err != nil || b.Alerts[0].MatchedTx != firstMatch {
		t.Fatalf("alert match changed on second run: %+v", b.Alerts[0])
	}

	// Budget 0 disables
	b, err = saveBudget(httptest.NewRequest("POST", "/", strings.NewReader(`{"key":"overall","paise":0}`)))
	if err != nil || len(b.Budgets) != 0 {
		t.Fatalf("expected budget 0 to disable, got %+v", b.Budgets)
	}
}
