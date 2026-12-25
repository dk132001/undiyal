package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPhase5CategorizationPriorityAndOneTimeEdit(t *testing.T) {
	t.Chdir(t.TempDir())

	// Add rules: payee default + payee+memo override
	if _, err := saveRule(httptest.NewRequest("POST", "/", strings.NewReader(`{"payee":"ramesh","category":"Groceries"}`))); err != nil {
		t.Fatal(err)
	}
	if _, err := saveRule(httptest.NewRequest("POST", "/", strings.NewReader(`{"payee":"ramesh","memo":"tea","category":"Food"}`))); err != nil {
		t.Fatal(err)
	}

	csvData := strings.Join([]string{
		"Date,Narration,Debit",
		"25/12/2026,UPI/DR/123456/RAMESH/YESB/ramesh@ybl/Tea,20.00",
		"25/12/2026,UPI/DR/123457/RAMESH/YESB/ramesh@ybl/Milk,60.00",
		"25/12/2026,UPI/DR/123458/SWIGGY/ICIC/swiggy@icici/Dinner,250.00",
		"25/12/2026,UPI/DR/123459/UNKNOWN SHOP/SBIN/unk@sbi/Misc,90.00",
	}, "\n")

	b, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(csvData)))
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Expenses) != 4 {
		t.Fatalf("expected 4 expenses, got %d", len(b.Expenses))
	}
	// 1: payee+memo -> Food; raw narration preserved
	if b.Expenses[0].Category != "Food" || b.Expenses[0].Payee != "ramesh" || b.Expenses[0].Memo != "tea" || !strings.Contains(b.Expenses[0].OriginalNarration, "UPI/DR/123456") {
		t.Fatalf("row 0 mismatch: %+v", b.Expenses[0])
	}
	// 2: payee default -> Groceries
	if b.Expenses[1].Category != "Groceries" {
		t.Fatalf("row 1 mismatch: %+v", b.Expenses[1])
	}
	// 3: local UPI/merchant directory -> Food
	if b.Expenses[2].Category != "Food" {
		t.Fatalf("row 2 mismatch: %+v", b.Expenses[2])
	}
	// 4: unknown -> Other + NeedsReview=true
	if b.Expenses[3].Category != "Other" || !b.Expenses[3].NeedsReview {
		t.Fatalf("row 3 mismatch: %+v", b.Expenses[3])
	}

	// Save and perform a one-time category change (learnRule=false)
	savePayload, _ := json.Marshal(Batch{Expenses: []Expense{b.Expenses[3]}})
	saved, err := save(httptest.NewRequest("POST", "/", strings.NewReader(string(savePayload))))
	if err != nil {
		t.Fatal(err)
	}
	tx := saved.Expenses[0]
	tx.Category = "Gifts"
	editPayload, _ := json.Marshal(map[string]any{
		"id": tx.ID, "accountId": tx.AccountID, "item": tx.Item, "category": "Gifts", "date": tx.Date, "paise": tx.Paise, "learnRule": false,
	})
	if _, err := updateExpense(httptest.NewRequest("POST", "/", strings.NewReader(string(editPayload)))); err != nil {
		t.Fatal(err)
	}

	// Next month's identical unknown shop must NOT inherit "Gifts"
	nextMonthCSV := "Date,Narration,Debit\n25/01/2027,UPI/DR/999999/UNKNOWN SHOP/SBIN/unk@sbi/Misc,90.00\n"
	bNext, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(nextMonthCSV)))
	if err != nil {
		t.Fatal(err)
	}
	if bNext.Expenses[0].Category != "Other" || !bNext.Expenses[0].NeedsReview {
		t.Fatalf("one-time edit leaked into next month: %+v", bNext.Expenses[0])
	}
}
