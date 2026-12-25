package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestStatementAIPrivacyPreviewAndSarvamCategorize(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("SARVAM_API_KEY", "test-key")

	// 1. Preview should deduplicate, skip generic UPI, and exclude credits/transfers.
	previewReqBody := `{"items":[
		{"tempId":"0","item":"SARAVANA BHAVAN","originalNarration":"UPI/DR/998877665544/SARAVANA BHAVAN/YESB/ramesh@ybl/Lunch","payee":"saravana bhavan","category":"Other","direction":"debit","needsReview":true},
		{"tempId":"1","item":"SARAVANA BHAVAN","originalNarration":"UPI/DR/998877665545/SARAVANA BHAVAN/YESB/ramesh@ybl/Dinner","payee":"saravana bhavan","category":"Other","direction":"debit","needsReview":true},
		{"tempId":"2","item":"UPI PAYMENT","originalNarration":"UPI/DR/555555/9876543210@ybl","payee":"","category":"Other","direction":"debit","needsReview":true},
		{"tempId":"3","item":"Salary","originalNarration":"NEFT SALARY","payee":"employer","category":"Income","direction":"credit"},
		{"tempId":"4","item":"Self transfer","originalNarration":"SELF TRANSFER","payee":"self","category":"Self transfer","direction":"debit"}
	]}`
	reqPrev := httptest.NewRequest("POST", "/api/ai/categorize/preview", strings.NewReader(previewReqBody))
	reqPrev.Header.Set("X-PaisaBol", "1")
	recPrev := httptest.NewRecorder()
	categorizePreviewHandler(recPrev, reqPrev)
	if recPrev.Code != 200 {
		t.Fatalf("preview failed: %d %s", recPrev.Code, recPrev.Body.String())
	}
	var prevOut struct {
		Candidates         []categorizeCandidate `json:"candidates"`
		SkippedUnsafeCount int                   `json:"skippedUnsafeCount"`
	}
	if err := json.Unmarshal(recPrev.Body.Bytes(), &prevOut); err != nil {
		t.Fatal(err)
	}
	if len(prevOut.Candidates) != 1 || prevOut.Candidates[0].Hint != "saravana bhavan" || len(prevOut.Candidates[0].TempIDs) != 2 {
		t.Fatalf("expected 1 deduplicated candidate with 2 tempIds, got %+v", prevOut)
	}
	if prevOut.SkippedUnsafeCount != 1 {
		t.Fatalf("expected 1 skipped unsafe generic UPI row, got %d", prevOut.SkippedUnsafeCount)
	}

	// 2. Missing consent must be rejected.
	reqNoConsent := httptest.NewRequest("POST", "/api/ai/categorize", strings.NewReader(`{"consent":false,"candidates":[{"hintId":"h1","hint":"saravana bhavan"}]}`))
	reqNoConsent.Header.Set("X-PaisaBol", "1")
	recNoConsent := httptest.NewRecorder()
	categorizeWithSarvamHandler(recNoConsent, reqNoConsent)
	if recNoConsent.Code != 422 {
		t.Fatalf("expected 422 without consent, got %d", recNoConsent.Code)
	}

	// 3. Capture outbound payload to mocked Sarvam and verify zero PII/amounts/dates/UTRs.
	var capturedBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		capturedBody = string(raw)
		// Return valid h1, plus unknown h999, duplicate h1, and disallowed category Income (should all be filtered out).
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"results\":[{\"id\":\"h1\",\"category\":\"Dining\",\"uncertain\":false},{\"id\":\"h1\",\"category\":\"Shopping\",\"uncertain\":false},{\"id\":\"h999\",\"category\":\"Food\",\"uncertain\":false},{\"id\":\"h2\",\"category\":\"Income\",\"uncertain\":false}]}"}}]}`)
	}))
	defer srv.Close()
	oldBase := apiBase
	apiBase = srv.URL
	defer func() { apiBase = oldBase }()

	reqCat := httptest.NewRequest("POST", "/api/ai/categorize", strings.NewReader(`{"consent":true,"candidates":[{"hintId":"h1","hint":"saravana bhavan"},{"hintId":"h2","hint":"bonus"}]}`))
	reqCat.Header.Set("X-PaisaBol", "1")
	recCat := httptest.NewRecorder()
	categorizeWithSarvamHandler(recCat, reqCat)
	if recCat.Code != 200 {
		t.Fatalf("categorize failed: %d %s", recCat.Code, recCat.Body.String())
	}

	for _, forbidden := range []string{"998877665544", "ramesh@ybl", "9876543210", "2026-", "800", "500"} {
		if strings.Contains(capturedBody, forbidden) {
			t.Fatalf("privacy leak: outbound Sarvam payload contained %q: %s", forbidden, capturedBody)
		}
	}

	var catOut struct {
		Suggestions []categorizeSuggestion `json:"suggestions"`
		Offline     bool                   `json:"offline"`
	}
	if err := json.Unmarshal(recCat.Body.Bytes(), &catOut); err != nil {
		t.Fatal(err)
	}
	if catOut.Offline || len(catOut.Suggestions) != 1 || catOut.Suggestions[0].HintID != "h1" || catOut.Suggestions[0].Category != "Dining" {
		t.Fatalf("unexpected filtered suggestions: %+v", catOut)
	}
}

func TestStatementAIInsightsArithmeticAndSarvamFallback(t *testing.T) {
	t.Chdir(t.TempDir())
	accounts := []Account{{ID: "default", Name: "Default Account"}}
	expenses := []Expense{
		{ID: "d1", AccountID: "default", Date: "2026-12-10", Item: "Saravana Bhavan", Payee: "saravana bhavan", Category: "Dining", Direction: "debit", Paise: 50000},
		{ID: "d2", AccountID: "default", Date: "2026-12-15", Item: "Saravana Bhavan", Payee: "saravana bhavan", Category: "Dining", Direction: "debit", Paise: 30000},
		{ID: "d3", AccountID: "default", Date: "2026-12-18", Item: "Groceries", Payee: "groceries", Category: "Groceries", Direction: "debit", Paise: 50000},
		{ID: "c1", AccountID: "default", Date: "2026-12-19", Item: "Grocery Refund", Category: "Refund", Direction: "credit", Paise: 10000},
		{ID: "d4", AccountID: "default", Date: "2026-12-20", Item: "Self transfer", Category: "Self transfer", Direction: "debit", Paise: 30000},
		{ID: "c2", AccountID: "default", Date: "2026-12-21", Item: "Salary", Category: "Income", Direction: "credit", Paise: 500000},
	}

	ins := computeInsights(expenses, accounts, "default", "2026-12-01", "2026-12-31")
	if ins.Summary.NetSpendPaise != 120000 {
		t.Fatalf("expected NetSpendPaise=120000 (₹1,200), got %d", ins.Summary.NetSpendPaise)
	}
	if len(ins.TopCategories) != 2 || ins.TopCategories[0].Category != "Dining" || ins.TopCategories[0].Paise != 80000 || ins.TopCategories[0].Percent != 66.7 {
		t.Fatalf("unexpected top category Dining: %+v", ins.TopCategories)
	}
	if ins.TopCategories[1].Category != "Groceries" || ins.TopCategories[1].Paise != 40000 || ins.TopCategories[1].Percent != 33.3 {
		t.Fatalf("unexpected net Groceries (₹400): %+v", ins.TopCategories)
	}
	if ins.SavingsScenario == nil || ins.SavingsScenario.Category != "Dining" || ins.SavingsScenario.SavingsPaise != 8000 {
		t.Fatalf("expected ₹80 savings scenario at 10%% less Dining, got %+v", ins.SavingsScenario)
	}
	if ins.PreviousComparison.HasPrevious {
		t.Fatalf("expected HasPrevious=false when no prior period data exists")
	}
	if len(ins.RepeatedMerchants) != 1 || ins.RepeatedMerchants[0].Count != 2 || ins.RepeatedMerchants[0].Paise != 80000 {
		t.Fatalf("unexpected repeated merchants: %+v", ins.RepeatedMerchants)
	}

	// Empty ledger must not divide by zero
	unmatched := append([]Expense(nil), expenses...)
	unmatched[3].Item = "Refund"
	unmatched[3].Payee = ""
	unmatched[3].Reference = ""
	unmatched[3].MatchedRefundTo = ""
	u := computeInsights(unmatched, accounts, "default", "2026-12-01", "2026-12-31")
	if u.TopCategories[0].Percent+u.TopCategories[1].Percent != 100 {
		t.Fatalf("incorrect category shares: %+v", u.TopCategories)
	}
	emptyIns := computeInsights(nil, accounts, "all", "", "")
	if emptyIns.CoveragePercent != 0 || emptyIns.Summary.NetSpendPaise != 0 {
		t.Fatalf("unexpected empty insights: %+v", emptyIns)
	}

	// Save synthetic ledger and test POST /api/ai/insights privacy + Tamil/English + offline fallback
	if err := writeLedger(&Batch{Expenses: expenses, Accounts: accounts}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SARVAM_API_KEY", "test-key")
	var capturedInsightsBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		capturedInsightsBody = string(raw)
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"items\":[{\"id\":\"top_category\",\"text\":\"உணவு செலவு {{TOP_AMOUNT}} (மொத்தம் {{NET_SPEND}}).\"},{\"id\":\"savings_scenario\",\"text\":\"10% குறைத்தால் {{SAVINGS_AMOUNT}} சேமிக்கலாம்.\"}]}"}}]}`)
	}))
	defer srv.Close()
	oldBase := apiBase
	apiBase = srv.URL
	defer func() { apiBase = oldBase }()

	reqTa := httptest.NewRequest("POST", "/api/ai/insights", strings.NewReader(`{"consent":true,"lang":"ta","accountId":"default","from":"2026-12-01","to":"2026-12-31"}`))
	reqTa.Header.Set("X-PaisaBol", "1")
	recTa := httptest.NewRecorder()
	aiInsightsHandler(recTa, reqTa)
	if recTa.Code != 200 {
		t.Fatalf("aiInsightsHandler failed: %d %s", recTa.Code, recTa.Body.String())
	}
	// Verify no merchant names, dates, or exact rupee amounts were sent
	for _, forbidden := range []string{"Saravana", "2026-12-10", "50000", "120000", "800"} {
		if strings.Contains(capturedInsightsBody, forbidden) {
			t.Fatalf("privacy leak in insights payload (%q): %s", forbidden, capturedInsightsBody)
		}
	}
	var taOut struct {
		Mode    string   `json:"mode"`
		Bullets []string `json:"bullets"`
	}
	if err := json.Unmarshal(recTa.Body.Bytes(), &taOut); err != nil {
		t.Fatal(err)
	}
	if taOut.Mode != "sarvam" || len(taOut.Bullets) != 2 || !strings.Contains(taOut.Bullets[0], "₹800") || !strings.Contains(taOut.Bullets[0], "₹1,200") || !strings.Contains(taOut.Bullets[1], "₹80") {
		t.Fatalf("unexpected Tamil Sarvam insights with local number insertion: %+v", taOut)
	}

	// Declined consent -> deterministic offline mode
	reqDeclined := httptest.NewRequest("POST", "/api/ai/insights", strings.NewReader(`{"consent":false,"lang":"en","accountId":"default","from":"2026-12-01","to":"2026-12-31"}`))
	reqDeclined.Header.Set("X-PaisaBol", "1")
	recDeclined := httptest.NewRecorder()
	aiInsightsHandler(recDeclined, reqDeclined)
	var decOut struct {
		Mode    string   `json:"mode"`
		Bullets []string `json:"bullets"`
	}
	_ = json.Unmarshal(recDeclined.Body.Bytes(), &decOut)
	if decOut.Mode != "offline" || len(decOut.Bullets) == 0 || !strings.Contains(decOut.Bullets[0], "₹1,200") {
		t.Fatalf("expected deterministic offline fallback, got %+v", decOut)
	}
}
