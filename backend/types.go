package main

type Account struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	OpeningPaise int64  `json:"openingPaise,omitempty"`
	HasOpening   bool   `json:"hasOpening,omitempty"`
}

type Expense struct {
	MerchantKey       string `json:"merchantKey,omitempty"`
	LearnCategory     bool   `json:"learnCategory,omitempty"`
	ID                string `json:"id"`
	AccountID         string `json:"accountId"`
	Item              string `json:"item"`
	OriginalNarration string `json:"originalNarration"`
	Reference         string `json:"reference,omitempty"`
	Direction         string `json:"direction"`
	Source            string `json:"source"`
	Category          string `json:"category"`
	Date              string `json:"date"`
	Paise             int64  `json:"paise"`
	DeletedAt         string `json:"deletedAt,omitempty"`
	Payee             string `json:"payee,omitempty"`
	Memo              string `json:"memo,omitempty"`
	NeedsReview       bool   `json:"needsReview,omitempty"`
	MatchedRefundTo   string `json:"matchedRefundTo,omitempty"`
	MatchedAlertID    string `json:"matchedAlertId,omitempty"`
}

type SkippedRow struct {
	Row    int    `json:"row"`
	Raw    string `json:"raw,omitempty"`
	Reason string `json:"reason"`
}

type BalanceCheck struct {
	Status               string `json:"status"` // "verified", "mismatch", "missing"
	OpeningPaise         int64  `json:"openingPaise,omitempty"`
	ClosingPaise         int64  `json:"closingPaise,omitempty"`
	ComputedClosingPaise int64  `json:"computedClosingPaise,omitempty"`
	DifferencePaise      int64  `json:"differencePaise,omitempty"`
}

type BankAlert struct {
	ID        string `json:"id"`
	AccountID string `json:"accountId"`
	Date      string `json:"date"`
	Item      string `json:"item"`
	Direction string `json:"direction"`
	Paise     int64  `json:"paise"`
	UTR       string `json:"utr,omitempty"`
	RawText   string `json:"rawText"`
	MatchedTx string `json:"matchedTxId,omitempty"`
}

type CategoryRule struct {
	ID       string `json:"id"`
	Payee    string `json:"payee"`
	Memo     string `json:"memo,omitempty"`
	Category string `json:"category"`
}

type UndoSnapshot struct {
	ID          string    `json:"id"`
	CreatedAt   string    `json:"createdAt"`
	Label       string    `json:"label"`
	Expenses    []Expense `json:"expenses"`
	Trash       []Expense `json:"trash,omitempty"`
	EditedSince bool      `json:"editedSince,omitempty"`
}

type Batch struct {
	CategoryTypes   map[string]string      `json:"categoryTypes,omitempty"`
	Goals           map[string]SavingsGoal `json:"goals,omitempty"`
	Expenses        []Expense              `json:"expenses"`
	Credits         []Expense              `json:"credits,omitempty"`
	Trash           []Expense              `json:"trash,omitempty"`
	Accounts        []Account              `json:"accounts,omitempty"`
	Budgets         map[string]int64       `json:"budgets,omitempty"`
	Rules           []CategoryRule         `json:"rules,omitempty"`
	Alerts          []BankAlert            `json:"alerts,omitempty"`
	AssistEnabled   bool                   `json:"assistEnabled,omitempty"`
	UndoStack       []UndoSnapshot         `json:"undoStack,omitempty"`
	IsImport        bool                   `json:"isImport,omitempty"`
	ImportLabel     string                 `json:"importLabel,omitempty"`
	Transcript      string                 `json:"transcript,omitempty"`
	Skipped         int                    `json:"skipped,omitempty"`
	SkippedRows     []SkippedRow           `json:"skippedRows,omitempty"`
	Warnings        []string               `json:"warnings,omitempty"`
	CanUndo         bool                   `json:"canUndo,omitempty"`
	UndoEditedSince bool                   `json:"undoEditedSince,omitempty"`
	UndoLabel       string                 `json:"undoLabel,omitempty"`
	AmbiguousDates  bool                   `json:"ambiguousDates,omitempty"`
	BalanceCheck    *BalanceCheck          `json:"balanceCheck,omitempty"`
	Sheets          []string               `json:"sheets,omitempty"`
	SelectedSheet   string                 `json:"selectedSheet,omitempty"`
	HiddenSheets    []string               `json:"hiddenSheets,omitempty"`
}
