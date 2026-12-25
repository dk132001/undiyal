package main

import (
	"encoding/csv"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type SummaryResult struct {
	AccountID           string   `json:"accountId"`
	From                string   `json:"from,omitempty"`
	To                  string   `json:"to,omitempty"`
	HasOpening          bool     `json:"hasOpening"`
	OpeningPaise        int64    `json:"openingPaise"`
	ClosingPaise        int64    `json:"closingPaise"`
	GrossDebitsPaise    int64    `json:"grossDebitsPaise"`
	ExcludedDebitsPaise int64    `json:"excludedDebitsPaise"`
	EligibleDebitsPaise int64    `json:"eligibleDebitsPaise"`
	TotalCreditsPaise   int64    `json:"totalCreditsPaise"`
	RefundsPaise        int64    `json:"refundsPaise"`
	NetSpendPaise       int64    `json:"netSpendPaise"`
	UncertainRefundIDs  []string `json:"uncertainRefundIds,omitempty"`
}

type TallyRow struct {
	Row      int    `json:"row,omitempty"`
	ID       string `json:"id,omitempty"`
	Date     string `json:"date"`
	Item     string `json:"item"`
	Category string `json:"category"`
	Paise    int64  `json:"paise"`
}

type TallyGroup struct {
	Date        string `json:"date"`
	Item        string `json:"item"`
	Paise       int64  `json:"paise"`
	KanakkuRows []int  `json:"kanakkuRows"`
	UndiyalIDs  []string `json:"undiyalIds"`
}

type TallyResponse struct {
	Summary              SummaryResult `json:"summary"`
	MatchedCount         int           `json:"matchedCount"`
	KanakkuExcludedPaise int64         `json:"kanakkuExcludedPaise"`
	KanakkuDebitsPaise   int64         `json:"kanakkuDebitsPaise"`
	KanakkuRefundsPaise  int64         `json:"kanakkuRefundsPaise"`
	KanakkuNetPaise      int64         `json:"kanakkuNetPaise"`
	DebitDifferencePaise int64         `json:"debitDifferencePaise"`
	NetDifferencePaise   int64         `json:"netDifferencePaise"`
	OnlyInKanakku        []TallyRow    `json:"onlyInKanakku,omitempty"`
	OnlyInUndiyal        []TallyRow    `json:"onlyInUndiyal,omitempty"`
	Ambiguous            []TallyGroup  `json:"ambiguous,omitempty"`
	Repeated             []TallyGroup  `json:"repeated,omitempty"`
}

func isExcludedCategory(cat string) bool {
	switch strings.ToLower(strings.TrimSpace(cat)) {
	case "credit bill", "self transfer", "currency exchange":
		return true
	}
	return false
}

func normMerchant(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(s))), " ")
}

func refundMerchantMatches(debitItem, creditItem string) bool {
	dn := normMerchant(debitItem)
	cn := normMerchant(creditItem)
	cn = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(cn, "refund"), "reversal"))
	if dn == "" || cn == "" {
		return false
	}
	if dn == cn || strings.Contains(dn, cn) || strings.Contains(cn, dn) {
		return true
	}
	for _, cw := range strings.Fields(cn) {
		if len(cw) < 5 {
			continue
		}
		for _, dw := range strings.Fields(dn) {
			if len(dw) >= 5 && cw[:5] == dw[:5] {
				return true
			}
		}
	}
	return false
}

func inDateRange(d, from, to string) bool {
	if from != "" && d < from {
		return false
	}
	if to != "" && d > to {
		return false
	}
	return true
}

func computeSummary(expenses []Expense, accounts []Account, accountID, from, to string) SummaryResult {
	res := SummaryResult{AccountID: accountID, From: from, To: to}
	if res.AccountID == "" {
		res.AccountID = "all"
	}
	for _, a := range accounts {
		if (res.AccountID == "all" || a.ID == res.AccountID) && a.HasOpening {
			res.HasOpening = true
			res.OpeningPaise += a.OpeningPaise
		}
	}

	var debits []Expense
	var credits []Expense
	for _, e := range expenses {
		if res.AccountID != "all" && e.AccountID != res.AccountID {
			continue
		}
		if !inDateRange(e.Date, from, to) {
			continue
		}
		if e.Direction == "credit" {
			res.TotalCreditsPaise += e.Paise
			credits = append(credits, e)
		} else {
			res.GrossDebitsPaise += e.Paise
			if isExcludedCategory(e.Category) {
				res.ExcludedDebitsPaise += e.Paise
			} else {
				res.EligibleDebitsPaise += e.Paise
				debits = append(debits, e)
			}
		}
	}

	// Match refunds within account: explicit MatchedRefundTo -> Reference -> unambiguous merchant.
	remainingByDebit := map[string]int64{}
	for _, d := range debits {
		remainingByDebit[d.ID] = d.Paise
	}
	usedRefund := map[string]bool{}

	for _, c := range credits {
		if strings.ToLower(strings.TrimSpace(c.Category)) != "refund" && c.MatchedRefundTo == "" {
			continue
		}
		matchedID := ""
		if c.MatchedRefundTo != "" {
			for _, d := range debits {
				if d.ID == c.MatchedRefundTo && d.AccountID == c.AccountID && remainingByDebit[d.ID] >= c.Paise {
					matchedID = d.ID
					break
				}
			}
		}
		if matchedID == "" && strings.TrimSpace(c.Reference) != "" {
			ref := strings.TrimSpace(c.Reference)
			var cands []string
			for _, d := range debits {
				if d.AccountID == c.AccountID && strings.EqualFold(strings.TrimSpace(d.Reference), ref) && remainingByDebit[d.ID] >= c.Paise {
					cands = append(cands, d.ID)
				}
			}
			if len(cands) == 1 {
				matchedID = cands[0]
			}
		}
		if matchedID == "" {
			var cands []string
			for _, d := range debits {
				if d.AccountID != c.AccountID || remainingByDebit[d.ID] < c.Paise {
					continue
				}
				if refundMerchantMatches(d.Item, c.Item) {
					cands = append(cands, d.ID)
				}
			}
			if len(cands) == 1 {
				matchedID = cands[0]
			}
		}

		if matchedID != "" {
			remainingByDebit[matchedID] -= c.Paise
			res.RefundsPaise += c.Paise
			usedRefund[c.ID] = true
		} else {
			// Flag uncertain refund match for user review, but subtract once if categorized as Refund.
			res.UncertainRefundIDs = append(res.UncertainRefundIDs, c.ID)
			if strings.ToLower(strings.TrimSpace(c.Category)) == "refund" && !usedRefund[c.ID] {
				res.RefundsPaise += c.Paise
				usedRefund[c.ID] = true
			}
		}
	}

	res.NetSpendPaise = res.EligibleDebitsPaise - res.RefundsPaise
	if res.HasOpening {
		res.ClosingPaise = res.OpeningPaise + res.TotalCreditsPaise - res.GrossDebitsPaise
	}
	return res
}

func summaryHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	b, err := load()
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	q := r.URL.Query()
	res := computeSummary(b.Expenses, b.Accounts, q.Get("accountId"), q.Get("from"), q.Get("to"))
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}

func tallyHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	var in struct {
		CSV       string `json:"csv"`
		AccountID string `json:"accountId"`
		From      string `json:"from"`
		To        string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid tally request", 422)
		return
	}
	if in.From != "" {
		if _, err := time.Parse("2006-01-02", in.From); err != nil {
			http.Error(w, "invalid from date", 422)
			return
		}
	}
	if in.To != "" {
		if _, err := time.Parse("2006-01-02", in.To); err != nil {
			http.Error(w, "invalid to date", 422)
			return
		}
	}
	b, err := load()
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	res, err := reconcileCSV(in.CSV, b.Expenses, b.Accounts, in.AccountID, in.From, in.To)
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}

func parseSignedPaise(s string) (int64, error) {
	s = strings.TrimSpace(s)
	neg := false
	if strings.HasPrefix(s, "-") {
		neg = true
		s = s[1:]
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 || parts[0] == "" {
		return 0, errors.New("invalid amount")
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil {
		return 0, err
	}
	var cents int64
	if len(parts) == 2 {
		if len(parts[1]) == 0 || len(parts[1]) > 2 {
			return 0, errors.New("invalid decimals")
		}
		cStr := (parts[1] + "00")[:2]
		cents, err = strconv.ParseInt(cStr, 10, 64)
		if err != nil {
			return 0, err
		}
	}
	p := whole*100 + cents
	if neg {
		return -p, nil
	}
	return p, nil
}

func reconcileCSV(csvText string, expenses []Expense, accounts []Account, accountID, from, to string) (TallyResponse, error) {
	rd := csv.NewReader(strings.NewReader(csvText))
	headers, err := rd.Read()
	if err != nil {
		return TallyResponse{}, errors.New("empty or invalid comparison CSV")
	}
	idx := map[string]int{}
	for i, h := range headers {
		idx[strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\ufeff")))] = i
	}
	for _, req := range []string{"date", "item", "amount", "category"} {
		if _, ok := idx[req]; !ok {
			return TallyResponse{}, errors.New("comparison CSV needs Date, Item, Amount, Category columns")
		}
	}

	summary := computeSummary(expenses, accounts, accountID, from, to)
	out := TallyResponse{Summary: summary}

	type group struct {
		date    string
		item    string
		paise   int64
		csvRows []TallyRow
		txRows  []TallyRow
	}
	groups := map[string]*group{}
	addGroup := func(key, date, item string, paise int64, isCSV bool, tr TallyRow) {
		g, ok := groups[key]
		if !ok {
			g = &group{date: date, item: item, paise: paise}
			groups[key] = g
		}
		if isCSV {
			g.csvRows = append(g.csvRows, tr)
		} else {
			g.txRows = append(g.txRows, tr)
		}
	}

	rowNum := 0
	included := 0
	for {
		rec, err := rd.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return TallyResponse{}, errors.New("invalid CSV row")
		}
		rowNum++
		date := strings.TrimSpace(rec[idx["date"]])
		if _, err := time.Parse("2006-01-02", date); err != nil {
			return TallyResponse{}, errors.New("invalid ISO date in comparison CSV")
		}
		if !inDateRange(date, from, to) {
			continue
		}
		included++
		item := strings.TrimSpace(rec[idx["item"]])
		cat := strings.TrimSpace(rec[idx["category"]])
		p, err := parseSignedPaise(rec[idx["amount"]])
		if err != nil {
			return TallyResponse{}, errors.New("invalid signed INR amount in comparison CSV")
		}
		if isExcludedCategory(cat) {
			if p < 0 {
				out.KanakkuExcludedPaise += -p
			}
			continue
		}
		if p > 0 && strings.EqualFold(cat, "Refund") {
			out.KanakkuRefundsPaise += p
			continue
		}
		if p >= 0 {
			continue
		}
		debitPaise := -p
		out.KanakkuDebitsPaise += debitPaise
		key := date + "|" + strconv.FormatInt(debitPaise, 10) + "|" + normMerchant(item)
		addGroup(key, date, item, debitPaise, true, TallyRow{Row: rowNum, Date: date, Item: item, Category: cat, Paise: debitPaise})
	}
	if included == 0 {
		return TallyResponse{}, errors.New("no comparison rows in selected date range")
	}

	for _, e := range expenses {
		if accountID != "" && accountID != "all" && e.AccountID != accountID {
			continue
		}
		if !inDateRange(e.Date, from, to) || e.Direction == "credit" || isExcludedCategory(e.Category) {
			continue
		}
		key := e.Date + "|" + strconv.FormatInt(e.Paise, 10) + "|" + normMerchant(e.Item)
		addGroup(key, e.Date, e.Item, e.Paise, false, TallyRow{ID: e.ID, Date: e.Date, Item: e.Item, Category: e.Category, Paise: e.Paise})
	}

	for _, g := range groups {
		cLen := len(g.csvRows)
		uLen := len(g.txRows)
		n := cLen
		if uLen < n {
			n = uLen
		}
		out.MatchedCount += n
		if cLen > 0 && uLen == 0 {
			out.OnlyInKanakku = append(out.OnlyInKanakku, g.csvRows...)
		} else if uLen > 0 && cLen == 0 {
			out.OnlyInUndiyal = append(out.OnlyInUndiyal, g.txRows...)
		} else {
			var kRows []int
			for _, r := range g.csvRows {
				kRows = append(kRows, r.Row)
			}
			var uIDs []string
			for _, r := range g.txRows {
				uIDs = append(uIDs, r.ID)
			}
			tg := TallyGroup{Date: g.date, Item: g.item, Paise: g.paise, KanakkuRows: kRows, UndiyalIDs: uIDs}
			if cLen != uLen {
				out.Ambiguous = append(out.Ambiguous, tg)
			} else if n > 1 {
				out.Repeated = append(out.Repeated, tg)
			}
		}
	}

	out.KanakkuNetPaise = out.KanakkuDebitsPaise - out.KanakkuRefundsPaise
	out.DebitDifferencePaise = summary.EligibleDebitsPaise - out.KanakkuDebitsPaise
	out.NetDifferencePaise = summary.NetSpendPaise - out.KanakkuNetPaise
	return out, nil
}
