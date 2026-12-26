package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var lock sync.Mutex

const defaultLedger = "data/ledger.json"

func ledgerPath() string {
	if p := strings.TrimSpace(os.Getenv("UNDIYAL_LEDGER")); p != "" {
		return p
	}
	return defaultLedger
}

func nowIST() time.Time {
	return time.Now().In(time.FixedZone("IST", 19800))
}

func newID(prefix string) string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%s_%d", prefix, time.Now().UnixNano())
	}
	return prefix + "_" + hex.EncodeToString(b[:])
}

func legacyID(prefix string, idx int, e Expense) string {
	h := sha256.Sum256([]byte(fmt.Sprintf("%d|%s|%s|%d|%s", idx, e.Date, e.Item, e.Paise, e.Category)))
	return prefix + "_" + hex.EncodeToString(h[:6])
}

func normalizeLedger(b *Batch) {
	if b.Expenses == nil {
		b.Expenses = []Expense{}
	}
	if b.Trash == nil {
		b.Trash = []Expense{}
	}
	hasDefault := false
	acctSet := map[string]bool{}
	for i := range b.Accounts {
		if b.Accounts[i].ID == "" {
			b.Accounts[i].ID = newID("acct")
		}
		if b.Accounts[i].ID == "default" {
			hasDefault = true
		}
		acctSet[b.Accounts[i].ID] = true
	}
	if !hasDefault {
		b.Accounts = append([]Account{{ID: "default", Name: "Default Account"}}, b.Accounts...)
		acctSet["default"] = true
	}
	normTx := func(list []Expense, prefix string) {
		for i := range list {
			if list[i].ID == "" {
				list[i].ID = legacyID(prefix, i, list[i])
			}
			if list[i].AccountID == "" || !acctSet[list[i].AccountID] {
				list[i].AccountID = "default"
			}
			if list[i].Direction != "credit" {
				list[i].Direction = "debit"
			}
			if list[i].OriginalNarration == "" {
				list[i].OriginalNarration = list[i].Item
			}
			if list[i].Source == "" {
				list[i].Source = "legacy"
			}
		}
	}
	normTx(b.Expenses, "leg")
	normTx(b.Trash, "trsh")
	b.CanUndo = len(b.UndoStack) > 0
	if b.CanUndo {
		top := b.UndoStack[len(b.UndoStack)-1]
		b.UndoEditedSince = top.EditedSince
		b.UndoLabel = top.Label
	} else {
		b.UndoEditedSince = false
		b.UndoLabel = ""
	}
}

func load() (Batch, error) {
	b := Batch{Expenses: []Expense{}}
	if isLedgerLocked() {
		return b, errors.New("ledger is locked")
	}
	data, err := os.ReadFile(ledgerPath())
	if errors.Is(err, os.ErrNotExist) {
		normalizeLedger(&b)
		return b, nil
	}
	if err != nil {
		return b, err
	}
	if _, enabled, _ := loadSecMeta(); enabled && len(activeDEK) == 32 {
		var env encryptedEnvelope
		if json.Unmarshal(data, &env) == nil && env.Format == "undiyal-ledger-v1" {
			nonce, err1 := base64.StdEncoding.DecodeString(env.Nonce)
			ct, err2 := base64.StdEncoding.DecodeString(env.Ciphertext)
			if err1 != nil || err2 != nil {
				return b, errors.New("damaged encrypted ledger")
			}
			plain, err := openAESGCM(activeDEK, nonce, ct, []byte("undiyal-ledger-v1"))
			if err != nil {
				return b, errors.New("failed to decrypt ledger")
			}
			data = plain
		}
	}
	if err := json.Unmarshal(data, &b); err != nil {
		return b, err
	}
	normalizeLedger(&b)
	return b, nil
}

func writeLedger(b *Batch) error {
	normalizeLedger(b)
	data, err := json.Marshal(b)
	if err != nil {
		return err
	}
	if _, enabled, _ := loadSecMeta(); enabled && len(activeDEK) == 32 {
		nonce, ct, err := sealAESGCM(activeDEK, data, []byte("undiyal-ledger-v1"))
		if err != nil {
			return err
		}
		env := encryptedEnvelope{
			Format:     "undiyal-ledger-v1",
			Nonce:      base64.StdEncoding.EncodeToString(nonce),
			Ciphertext: base64.StdEncoding.EncodeToString(ct),
		}
		data, err = json.Marshal(env)
		if err != nil {
			return err
		}
	}
	p := ledgerPath()
	if err = os.MkdirAll(filepath.Dir(p), 0700); err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err = os.WriteFile(tmp, data, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

func validateExpense(e *Expense, accounts []Account) error {
	if _, err := time.Parse("2006-01-02", e.Date); err != nil {
		return errors.New("check the date, description, category and positive INR amount")
	}
	if e.Paise <= 0 || e.Paise > 100000000000 {
		return errors.New("check the date, description, category and positive INR amount")
	}
	e.Item = strings.TrimSpace(e.Item)
	e.Category = strings.TrimSpace(e.Category)
	if e.Item == "" || e.Category == "" {
		return errors.New("check the date, description, category and positive INR amount")
	}
	if e.Direction == "" {
		e.Direction = "debit"
	}
	if e.Direction != "debit" && e.Direction != "credit" {
		return errors.New("direction must be debit or credit")
	}
	if e.AccountID == "" {
		e.AccountID = "default"
	}
	foundAcct := false
	for _, a := range accounts {
		if a.ID == e.AccountID {
			foundAcct = true
			break
		}
	}
	if !foundAcct {
		return errors.New("unknown account")
	}
	if e.OriginalNarration == "" {
		e.OriginalNarration = e.Item
	}
	if e.Source == "" {
		e.Source = "manual"
	}
	if e.ID == "" {
		e.ID = newID("tx")
	}
	return nil
}

func save(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil || r.Method == "GET" {
		return b, err
	}
	var input Batch
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil || len(input.Expenses) == 0 {
		return b, errors.New("select at least one expense")
	}
	for i := range input.Expenses {
		if err := validateExpense(&input.Expenses[i], b.Accounts); err != nil {
			return b, err
		}
	}
	if input.IsImport {
		for i, e := range input.Expenses {
			if e.LearnCategory {
				learnCorrection(&b, e)
				input.Expenses[i].LearnCategory = false
			}
		}
		snapExpenses := append([]Expense(nil), b.Expenses...)
		snapTrash := append([]Expense(nil), b.Trash...)
		label := strings.TrimSpace(input.ImportLabel)
		if label == "" {
			label = fmt.Sprintf("Import of %d item(s)", len(input.Expenses))
		}
		b.UndoStack = append(b.UndoStack, UndoSnapshot{
			ID:        newID("undo"),
			CreatedAt: nowIST().Format(time.RFC3339),
			Label:     label,
			Expenses:  snapExpenses,
			Trash:     snapTrash,
		})
		if len(b.UndoStack) > 5 {
			b.UndoStack = b.UndoStack[len(b.UndoStack)-5:]
		}
	} else if len(b.UndoStack) > 0 {
		b.UndoStack[len(b.UndoStack)-1].EditedSince = true
	}
	b.Expenses = append(input.Expenses, b.Expenses...)
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func updateExpense(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		Expense
		LearnRule bool `json:"learnRule"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.ID) == "" {
		return b, errors.New("missing transaction id")
	}
	idx := -1
	for i, e := range b.Expenses {
		if e.ID == in.ID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return b, errors.New("transaction not found")
	}
	existing := b.Expenses[idx]
	if in.OriginalNarration == "" {
		in.OriginalNarration = existing.OriginalNarration
	}
	if in.Source == "" {
		in.Source = existing.Source
	}
	if in.AccountID == "" {
		in.AccountID = existing.AccountID
	}
	if in.Direction == "" {
		in.Direction = existing.Direction
	}
	if in.Payee == "" {
		in.Payee = existing.Payee
		in.Memo = existing.Memo
	}
	if err := validateExpense(&in.Expense, b.Accounts); err != nil {
		return b, err
	}
	in.Expense.NeedsReview = strings.EqualFold(in.Expense.Category, "Other")
	b.Expenses[idx] = in.Expense
	if in.LearnRule {
		learnCorrection(&b, in.Expense)
	}
	if len(b.UndoStack) > 0 {
		b.UndoStack[len(b.UndoStack)-1].EditedSince = true
	}
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func deleteExpense(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.ID) == "" {
		return b, errors.New("missing transaction id")
	}
	for i, e := range b.Expenses {
		if e.ID == in.ID {
			e.DeletedAt = nowIST().Format(time.RFC3339)
			b.Trash = append([]Expense{e}, b.Trash...)
			b.Expenses = append(b.Expenses[:i], b.Expenses[i+1:]...)
			if len(b.UndoStack) > 0 {
				b.UndoStack[len(b.UndoStack)-1].EditedSince = true
			}
			if err := writeLedger(&b); err != nil {
				return b, err
			}
			return b, nil
		}
	}
	return b, errors.New("transaction not found")
}

func restoreExpense(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.ID) == "" {
		return b, errors.New("missing transaction id")
	}
	for i, e := range b.Trash {
		if e.ID == in.ID {
			e.DeletedAt = ""
			b.Expenses = append([]Expense{e}, b.Expenses...)
			b.Trash = append(b.Trash[:i], b.Trash[i+1:]...)
			if len(b.UndoStack) > 0 {
				b.UndoStack[len(b.UndoStack)-1].EditedSince = true
			}
			if err := writeLedger(&b); err != nil {
				return b, err
			}
			return b, nil
		}
	}
	return b, errors.New("deleted transaction not found")
}

func undoLastImport(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	if len(b.UndoStack) == 0 {
		return b, errors.New("no import to undo")
	}
	var in struct {
		Confirm               bool `json:"confirm"`
		ConfirmOverwriteEdits bool `json:"confirmOverwriteEdits"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || !in.Confirm {
		return b, errors.New("confirmation required to undo last import")
	}
	top := b.UndoStack[len(b.UndoStack)-1]
	if top.EditedSince && !in.ConfirmOverwriteEdits {
		return b, errors.New("intervening edits detected; confirm overwriting edits before undoing")
	}
	b.Expenses = top.Expenses
	b.Trash = top.Trash
	b.UndoStack = b.UndoStack[:len(b.UndoStack)-1]
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func resetLedger(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		Confirm bool `json:"confirm"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || !in.Confirm {
		return b, errors.New("confirmation required to reset ledger data")
	}
	b.Expenses = []Expense{}
	b.Trash = []Expense{}
	b.Alerts = []BankAlert{}
	b.UndoStack = nil
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func saveAccount(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in Account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return b, errors.New("invalid account payload")
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return b, errors.New("account name is required")
	}
	if in.ID == "" {
		in.ID = newID("acct")
		b.Accounts = append(b.Accounts, in)
	} else {
		updated := false
		for i := range b.Accounts {
			if b.Accounts[i].ID == in.ID {
				b.Accounts[i].Name = in.Name
				b.Accounts[i].OpeningPaise = in.OpeningPaise
				b.Accounts[i].HasOpening = in.HasOpening
				updated = true
				break
			}
		}
		if !updated {
			b.Accounts = append(b.Accounts, in)
		}
	}
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func deleteAccount(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.ID == "" {
		return b, errors.New("missing account id")
	}
	if in.ID == "default" {
		return b, errors.New("cannot delete default account")
	}
	for _, e := range b.Expenses {
		if e.AccountID == in.ID {
			return b, errors.New("account has active transactions")
		}
	}
	for _, e := range b.Trash {
		if e.AccountID == in.ID {
			return b, errors.New("account has deleted transactions in trash")
		}
	}
	idx := -1
	for i, a := range b.Accounts {
		if a.ID == in.ID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return b, errors.New("account not found")
	}
	b.Accounts = append(b.Accounts[:idx], b.Accounts[idx+1:]...)
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func endpoint(fn func(*http.Request) (Batch, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Header.Get("X-PaisaBol") != "1" {
			http.Error(w, "Use the local app", 403)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
		b, err := fn(r)
		for i, e := range b.Expenses {
			b.Expenses[i].MerchantKey = correctionKey(e)
		}
		if err != nil {
			code := 422
			if err.Error() == "ledger is locked" {
				code = 423
			}
			http.Error(w, err.Error(), code)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(b)
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/category-types", endpoint(customCategory))
	mux.HandleFunc("GET /api/goals", endpoint(savingsGoal))
	mux.HandleFunc("POST /api/goals", endpoint(savingsGoal))
	mux.HandleFunc("POST /api/coach", endpoint(coach))
	mux.HandleFunc("POST /api/coach/speak", endpoint(coach))
	mux.HandleFunc("POST /api/coach/translate", endpoint(coach))
	mux.HandleFunc("GET /api/expenses", endpoint(save))
	mux.HandleFunc("POST /api/expenses", endpoint(save))
	mux.HandleFunc("POST /api/merchant-category", endpoint(setMerchantCategory))
	mux.HandleFunc("POST /api/expenses/update", endpoint(updateExpense))
	mux.HandleFunc("POST /api/expenses/delete", endpoint(deleteExpense))
	mux.HandleFunc("POST /api/expenses/restore", endpoint(restoreExpense))
	mux.HandleFunc("POST /api/undo", endpoint(undoLastImport))
	mux.HandleFunc("POST /api/ledger/reset", endpoint(resetLedger))
	mux.HandleFunc("POST /api/accounts", endpoint(saveAccount))
	mux.HandleFunc("POST /api/accounts/delete", endpoint(deleteAccount))
	mux.HandleFunc("POST /api/rules", endpoint(saveRule))
	mux.HandleFunc("POST /api/rules/delete", endpoint(deleteRule))
	mux.HandleFunc("POST /api/budgets", endpoint(saveBudget))
	mux.HandleFunc("POST /api/alerts/parse", parseAlertHandler)
	mux.HandleFunc("POST /api/alerts", endpoint(saveAlert))
	mux.HandleFunc("POST /api/alerts/match", endpoint(matchAlerts))
	mux.HandleFunc("POST /api/alerts/delete", endpoint(deleteAlert))
	mux.HandleFunc("GET /api/security/status", securityStatusHandler)
	mux.HandleFunc("POST /api/security/enable", enableLockHandler)
	mux.HandleFunc("POST /api/security/unlock", unlockHandler)
	mux.HandleFunc("POST /api/security/lock", lockNowHandler)
	mux.HandleFunc("POST /api/security/change", changePassphraseHandler)
	mux.HandleFunc("POST /api/security/recover", recoverLockHandler)
	mux.HandleFunc("POST /api/backup/export", exportBackupHandler)
	mux.HandleFunc("POST /api/backup/restore", restoreBackupHandler)
	mux.HandleFunc("POST /api/text", endpoint(textEntry))
	mux.HandleFunc("POST /api/category-voice", endpoint(voice))
	mux.HandleFunc("POST /api/voice", endpoint(voice))
	mux.HandleFunc("POST /api/import", endpoint(statement))
	mux.HandleFunc("POST /api/import/spreadsheet", spreadsheetHandler)
	mux.HandleFunc("POST /api/import/ocr", ocrHandler)
	mux.HandleFunc("POST /api/ai/categorize/preview", categorizePreviewHandler)
	mux.HandleFunc("POST /api/ai/categorize", categorizeWithSarvamHandler)
	mux.HandleFunc("GET /api/insights", insightsHandler)
	mux.HandleFunc("POST /api/ai/insights", aiInsightsHandler)
	mux.HandleFunc("GET /api/summary", summaryHandler)
	mux.HandleFunc("POST /api/tally", tallyHandler)
	addr := strings.TrimSpace(os.Getenv("UNDIYAL_ADDR"))
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	server := http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Println("Undiyal API on http://" + server.Addr)
	log.Fatal(server.ListenAndServe())
}
