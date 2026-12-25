package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLedger(t *testing.T) {
	t.Chdir(t.TempDir())
	submit := func(s string) error {
		_, err := save(httptest.NewRequest("POST", "/", strings.NewReader(s)))
		return err
	}
	if err := submit(`{"expenses":[{"item":"Tea","date":"2026-12-25","category":"Food","paise":2050}]}`); err != nil {
		t.Fatal(err)
	}
	if err := submit(`{"expenses":[{"item":"Invalid","date":"2026-12-25","category":"Food","paise":-1}]}`); err == nil {
		t.Fatal("accepted negative amount")
	}
	b, err := load()
	if err != nil || len(b.Expenses) != 1 || b.Expenses[0].Paise != 2050 {
		t.Fatal(b, err)
	}
	if b.Expenses[0].ID == "" || b.Expenses[0].AccountID != "default" || b.Expenses[0].Direction != "debit" || b.Expenses[0].OriginalNarration != "Tea" {
		t.Fatalf("missing phase 1 normalized fields: %+v", b.Expenses[0])
	}
}

func TestPhase1LegacyMigrationEditDeleteRestoreAndAccounts(t *testing.T) {
	dir := t.TempDir()
	t.Chdir(dir)
	if err := os.MkdirAll("data", 0700); err != nil {
		t.Fatal(err)
	}
	legacy := `{"expenses":[{"item":"Legacy Chai","category":"Food","date":"2026-12-20","paise":1500}]}`
	if err := os.WriteFile(filepath.Join("data", "ledger.json"), []byte(legacy), 0600); err != nil {
		t.Fatal(err)
	}

	b1, err := load()
	if err != nil {
		t.Fatal(err)
	}
	if len(b1.Expenses) != 1 || len(b1.Accounts) != 1 || b1.Accounts[0].ID != "default" {
		t.Fatalf("unexpected load: %+v", b1)
	}
	tx := b1.Expenses[0]
	if tx.ID == "" || tx.AccountID != "default" || tx.Direction != "debit" || tx.OriginalNarration != "Legacy Chai" || tx.Source != "legacy" {
		t.Fatalf("unexpected migrated tx: %+v", tx)
	}
	// Deterministic legacy ID across reloads
	b2, err := load()
	if err != nil || b2.Expenses[0].ID != tx.ID {
		t.Fatalf("legacy ID not stable: %s vs %s", tx.ID, b2.Expenses[0].ID)
	}

	// Create Account A
	b, err := saveAccount(httptest.NewRequest("POST", "/", strings.NewReader(`{"name":"Account A","openingPaise":100000,"hasOpening":true}`)))
	if err != nil || len(b.Accounts) != 2 {
		t.Fatalf("saveAccount failed: %+v err=%v", b, err)
	}
	acctA := b.Accounts[1].ID

	// Edit transaction to move to Account A and change amount
	tx.AccountID = acctA
	tx.Item = "Masala Chai"
	tx.Paise = 2000
	editPayload, _ := json.Marshal(tx)
	b, err = updateExpense(httptest.NewRequest("POST", "/", strings.NewReader(string(editPayload))))
	if err != nil || b.Expenses[0].Item != "Masala Chai" || b.Expenses[0].OriginalNarration != "Legacy Chai" || b.Expenses[0].Paise != 2000 {
		t.Fatalf("update failed: %+v err=%v", b, err)
	}

	// Cannot delete account with active transaction
	if _, err := deleteAccount(httptest.NewRequest("POST", "/", strings.NewReader(`{"id":"`+acctA+`"}`))); err == nil {
		t.Fatal("expected error deleting account with active transactions")
	}

	// Reversible delete -> moves to trash
	b, err = deleteExpense(httptest.NewRequest("POST", "/", strings.NewReader(`{"id":"`+tx.ID+`"}`)))
	if err != nil || len(b.Expenses) != 0 || len(b.Trash) != 1 {
		t.Fatalf("delete failed: %+v err=%v", b, err)
	}

	// Restore -> moves back to active
	b, err = restoreExpense(httptest.NewRequest("POST", "/", strings.NewReader(`{"id":"`+tx.ID+`"}`)))
	if err != nil || len(b.Expenses) != 1 || len(b.Trash) != 0 || b.Expenses[0].DeletedAt != "" {
		t.Fatalf("restore failed: %+v err=%v", b, err)
	}

	// Reset ledger without confirm must fail
	if _, err := resetLedger(httptest.NewRequest("POST", "/", strings.NewReader(`{"confirm":false}`))); err == nil {
		t.Fatal("expected error resetting ledger without confirm")
	}

	// Reset ledger with confirm clears expenses while preserving Account A
	b, err = resetLedger(httptest.NewRequest("POST", "/", strings.NewReader(`{"confirm":true}`)))
	if err != nil || len(b.Expenses) != 0 || len(b.Trash) != 0 || len(b.Accounts) != 2 {
		t.Fatalf("unexpected state after resetLedger: %+v err=%v", b, err)
	}
}
