package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPhase4UndoPreservesAccountsAndWarnsOnEdits(t *testing.T) {
	t.Chdir(t.TempDir())
	b, err := saveAccount(httptest.NewRequest("POST", "/", strings.NewReader(`{"name":"Account B"}`)))
	if err != nil {
		t.Fatal(err)
	}
	acctB := b.Accounts[1].ID

	// Save initial manual expense
	b, err = save(httptest.NewRequest("POST", "/", strings.NewReader(`{"expenses":[{"item":"Initial","category":"Food","date":"2026-12-20","paise":1000,"accountId":"default"}]}`)))
	if err != nil || len(b.Expenses) != 1 || b.CanUndo {
		t.Fatalf("unexpected initial save: %+v err=%v", b, err)
	}

	// Save an import batch
	b, err = save(httptest.NewRequest("POST", "/", strings.NewReader(`{"isImport":true,"importLabel":"HDFC Dec","expenses":[{"item":"Coffee","category":"Food","date":"2026-12-25","paise":5000,"accountId":"`+acctB+`"}]}`)))
	if err != nil || len(b.Expenses) != 2 || !b.CanUndo || b.UndoEditedSince {
		t.Fatalf("unexpected import save: %+v err=%v", b, err)
	}

	// Intervening edit
	tx := b.Expenses[0]
	tx.Category = "Cafe"
	payload, _ := json.Marshal(tx)
	b, err = updateExpense(httptest.NewRequest("POST", "/", strings.NewReader(string(payload))))
	if err != nil || !b.UndoEditedSince {
		t.Fatalf("expected UndoEditedSince=true after edit, got %+v err=%v", b, err)
	}

	// Undo without confirmOverwriteEdits must fail
	if _, err := undoLastImport(httptest.NewRequest("POST", "/", strings.NewReader(`{"confirm":true}`))); err == nil {
		t.Fatal("expected error when intervening edits exist without confirmOverwriteEdits")
	}

	// Undo with confirmOverwriteEdits restores prior expenses and preserves Account B
	b, err = undoLastImport(httptest.NewRequest("POST", "/", strings.NewReader(`{"confirm":true,"confirmOverwriteEdits":true}`)))
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Expenses) != 1 || b.Expenses[0].Item != "Initial" || len(b.Accounts) != 2 || b.CanUndo {
		t.Fatalf("unexpected state after undo: %+v", b)
	}

	// Reload from disk to verify persistence
	reloaded, err := load()
	if err != nil || len(reloaded.Expenses) != 1 || len(reloaded.Accounts) != 2 {
		t.Fatalf("persistence check failed after undo: %+v err=%v", reloaded, err)
	}
}
