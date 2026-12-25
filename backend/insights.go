package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

type CategoryInsight struct {
	Category string  `json:"category"`
	Paise    int64   `json:"paise"`
	Percent  float64 `json:"percent"`
}

type MerchantInsight struct {
	Merchant string `json:"merchant"`
	Count    int    `json:"count"`
	Paise    int64  `json:"paise"`
}

type SavingsScenario struct {
	Category     string `json:"category"`
	ReducePct    int    `json:"reducePct"`
	SavingsPaise int64  `json:"savingsPaise"`
}

type PeriodComparison struct {
	HasPrevious      bool    `json:"hasPrevious"`
	PreviousFrom     string  `json:"previousFrom,omitempty"`
	PreviousTo       string  `json:"previousTo,omitempty"`
	PreviousNetPaise int64   `json:"previousNetPaise,omitempty"`
	ChangePaise      int64   `json:"changePaise,omitempty"`
	ChangePercent    float64 `json:"changePercent,omitempty"`
}

type InsightsResult struct {
	Recurring          []Pattern         `json:"recurring"`
	Alerts             []Pattern         `json:"alerts"`
	Opportunities      []CategoryInsight `json:"opportunities"`
	Summary            SummaryResult     `json:"summary"`
	TopCategories      []CategoryInsight `json:"topCategories"`
	RepeatedMerchants  []MerchantInsight `json:"repeatedMerchants"`
	PreviousComparison PeriodComparison  `json:"previousComparison"`
	UncategorizedCount int               `json:"uncategorizedCount"`
	TotalEligibleCount int               `json:"totalEligibleCount"`
	CoveragePercent    float64           `json:"coveragePercent"`
	SavingsScenario    *SavingsScenario  `json:"savingsScenario,omitempty"`
}

var nonDiscretionary = map[string]bool{
	"taxes": true, "cash": true, "transfer": true, "insurance": true, "investments": true, "vehicle & parts": true, "rent": true, "bills": true, "education": true, "health": true, "other": true,
}

func formatINR(paise int64) string {
	neg := paise < 0
	if neg {
		paise = -paise
	}
	rupees := paise / 100
	rem := paise % 100
	s := fmt.Sprintf("%d", rupees)
	// Indian grouping
	if len(s) > 3 {
		last3 := s[len(s)-3:]
		rest := s[:len(s)-3]
		var parts []string
		for len(rest) > 2 {
			parts = append([]string{rest[len(rest)-2:]}, parts...)
			rest = rest[:len(rest)-2]
		}
		if rest != "" {
			parts = append([]string{rest}, parts...)
		}
		s = strings.Join(parts, ",") + "," + last3
	}
	if rem > 0 {
		s = fmt.Sprintf("%s.%02d", s, rem)
	}
	if neg {
		return "-₹" + s
	}
	return "₹" + s
}

func computeInsights(expenses []Expense, accounts []Account, accountID, from, to string, kinds ...map[string]string) InsightsResult {
	if accountID == "" {
		accountID = "all"
	}
	summary := computeSummary(expenses, accounts, accountID, from, to)

	var debits []Expense
	var credits []Expense
	for _, e := range expenses {
		if accountID != "all" && e.AccountID != accountID {
			continue
		}
		if !inDateRange(e.Date, from, to) {
			continue
		}
		if e.Direction == "credit" {
			credits = append(credits, e)
		} else if !isExcludedCategory(e.Category) {
			debits = append(debits, e)
		}
	}

	// Track per-debit remaining amount so matched refunds reduce that debit's category net spend.
	remByID := map[string]int64{}
	catByID := map[string]string{}
	catPaise := map[string]int64{}
	merchantCount := map[string]int{}
	merchantPaise := map[string]int64{}
	merchantDisplay := map[string]string{}
	uncertain := map[string]bool{}
	uncategorized := 0

	for _, d := range debits {
		remByID[d.ID] = d.Paise
		catByID[d.ID] = d.Category
		catPaise[d.Category] += d.Paise
		if strings.EqualFold(strings.TrimSpace(d.Category), "Other") || d.NeedsReview {
			uncategorized++
			uncertain[d.Category] = true
		}
		mKey := normMerchant(d.Payee)
		if mKey == "" {
			mKey = normMerchant(d.Item)
		}
		if mKey != "" {
			merchantCount[mKey]++
			merchantPaise[mKey] += d.Paise
			if merchantDisplay[mKey] == "" {
				if d.Payee != "" {
					merchantDisplay[mKey] = d.Payee
				} else {
					merchantDisplay[mKey] = d.Item
				}
			}
		}
	}

	// Subtract matched refunds from their matched debit's category (at most once).
	for _, c := range credits {
		if !strings.EqualFold(strings.TrimSpace(c.Category), "Refund") && c.MatchedRefundTo == "" {
			continue
		}
		matchedID := ""
		if c.MatchedRefundTo != "" && remByID[c.MatchedRefundTo] >= c.Paise {
			matchedID = c.MatchedRefundTo
		}
		if matchedID == "" && strings.TrimSpace(c.Reference) != "" {
			ref := strings.TrimSpace(c.Reference)
			var cands []string
			for _, d := range debits {
				if d.AccountID == c.AccountID && strings.EqualFold(strings.TrimSpace(d.Reference), ref) && remByID[d.ID] >= c.Paise {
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
				if d.AccountID != c.AccountID || remByID[d.ID] < c.Paise {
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
			remByID[matchedID] -= c.Paise
			cat := catByID[matchedID]
			catPaise[cat] -= c.Paise
			if catPaise[cat] < 0 {
				catPaise[cat] = 0
			}
		}
	}

	topCats := []CategoryInsight{}
	// Unmatched refunds affect net spend but cannot be charged to a category.
	var allocated int64
	for _, amount := range catPaise {
		allocated += amount
	}
	for cat, p := range catPaise {
		if p <= 0 {
			continue
		}
		pct := 0.0
		if allocated > 0 {
			pct = math.Round((float64(p)/float64(allocated))*1000) / 10
		}
		topCats = append(topCats, CategoryInsight{Category: cat, Paise: p, Percent: pct})
	}
	sort.Slice(topCats, func(i, j int) bool {
		if topCats[i].Paise != topCats[j].Paise {
			return topCats[i].Paise > topCats[j].Paise
		}
		return topCats[i].Category < topCats[j].Category
	})

	repeated := []MerchantInsight{}
	for k, cnt := range merchantCount {
		if cnt >= 2 {
			repeated = append(repeated, MerchantInsight{
				Merchant: merchantDisplay[k],
				Count:    cnt,
				Paise:    merchantPaise[k],
			})
		}
	}
	sort.Slice(repeated, func(i, j int) bool {
		if repeated[i].Paise != repeated[j].Paise {
			return repeated[i].Paise > repeated[j].Paise
		}
		return repeated[i].Merchant < repeated[j].Merchant
	})

	coverage := 0.0
	if len(debits) > 0 {
		coverage = math.Round((float64(len(debits)-uncategorized)/float64(len(debits)))*1000) / 10
	}

	// Exclude one-offs, uncertain categories and unusually large individual purchases.
	recurring, alerts := patterns(expenses, accountID, from, to)
	samples := map[string][]int64{}
	for _, e := range debits {
		if remByID[e.ID] > 0 {
			samples[e.Category] = append(samples[e.Category], remByID[e.ID])
		}
	}
	var scenario *SavingsScenario
	var opportunities []CategoryInsight
	for _, c := range topCats {
		flexible := false
		switch c.Category {
		case "Dining", "Food", "Shopping", "Entertainment", "Personal Care":
			flexible = true
		}
		if len(kinds) > 0 && kinds[0][c.Category] != "" {
			flexible = kinds[0][c.Category] == "Flexible"
		}
		amounts := samples[c.Category]
		if !flexible || uncertain[c.Category] || len(amounts) < 2 || c.Paise < 1000 {
			continue
		}
		sort.Slice(amounts, func(i, j int) bool { return amounts[i] < amounts[j] })
		typical := amounts[(len(amounts)-1)/2]
		base := int64(0)
		count := 0
		for _, v := range amounts {
			if v <= typical*2 {
				base += v
				count++
			}
		}
		if count < 2 || base < 1000 {
			continue
		}
		c.Paise = base
		c.Percent = 0
		opportunities = append(opportunities, c)
	}
	sort.SliceStable(opportunities, func(i, j int) bool { return opportunities[i].Paise > opportunities[j].Paise })
	if len(opportunities) > 0 {
		c := opportunities[0]
		scenario = &SavingsScenario{Category: c.Category, ReducePct: 10, SavingsPaise: c.Paise / 10}
	}
	// Compare full calendar months when selected. (only when both from/to exist and prior period has data).
	var prevComp PeriodComparison
	if from != "" && to != "" {
		tFrom, err1 := time.Parse("2006-01-02", from)
		tTo, err2 := time.Parse("2006-01-02", to)
		if err1 == nil && err2 == nil && !tTo.Before(tFrom) {
			days := int(tTo.Sub(tFrom).Hours()/24) + 1
			pTo := tFrom.AddDate(0, 0, -1).Format("2006-01-02")
			pFrom := tFrom.AddDate(0, 0, -days).Format("2006-01-02")
			if tFrom.Day() == 1 && tFrom.AddDate(0, 1, -1).Equal(tTo) {
				pFrom = tFrom.AddDate(0, -1, 0).Format("2006-01-02")
			}
			hasPriorTx := false
			for _, e := range expenses {
				if (accountID == "all" || e.AccountID == accountID) && inDateRange(e.Date, pFrom, pTo) {
					hasPriorTx = true
					break
				}
			}
			if hasPriorTx {
				prevSum := computeSummary(expenses, accounts, accountID, pFrom, pTo)
				if prevSum.NetSpendPaise > 0 {
					diff := summary.NetSpendPaise - prevSum.NetSpendPaise
					pct := math.Round((float64(diff)/float64(prevSum.NetSpendPaise))*1000) / 10
					prevComp = PeriodComparison{
						HasPrevious:      true,
						PreviousFrom:     pFrom,
						PreviousTo:       pTo,
						PreviousNetPaise: prevSum.NetSpendPaise,
						ChangePaise:      diff,
						ChangePercent:    pct,
					}
				}
			}
		}
	}

	return InsightsResult{Recurring: recurring, Alerts: alerts, Opportunities: opportunities,
		Summary:            summary,
		TopCategories:      topCats,
		RepeatedMerchants:  repeated,
		PreviousComparison: prevComp,
		UncategorizedCount: uncategorized,
		TotalEligibleCount: len(debits),
		CoveragePercent:    coverage,
		SavingsScenario:    scenario,
	}
}

func buildDeterministicInsights(ins InsightsResult, lang string) []string {
	var lines []string
	if ins.TotalEligibleCount == 0 {
		if lang == "ta" {
			return []string{"தேர்ந்தெடுக்கப்பட்ட காலத்தில் செலவுகள் எதுவும் இல்லை."}
		}
		return []string{"No eligible spending transactions in the selected period."}
	}
	if lang == "ta" {
		lines = append(lines, fmt.Sprintf("நிகர செலவு: %s (தள்ளுபடி/திரும்பப் பெற்றது: %s, விலக்கப்பட்ட பரிமாற்றம்: %s).",
			formatINR(ins.Summary.NetSpendPaise), formatINR(ins.Summary.RefundsPaise), formatINR(ins.Summary.ExcludedDebitsPaise)))
		if len(ins.TopCategories) > 0 {
			top := ins.TopCategories[0]
			lines = append(lines, fmt.Sprintf("முதன்மை வகை: %s — %s (%.1f%%).", top.Category, formatINR(top.Paise), top.Percent))
		}
		if ins.SavingsScenario != nil {
			lines = append(lines, fmt.Sprintf("சேமிப்பு வாய்ப்பு: %s செலவை %d%% குறைத்தால் சுமார் %s சேமிக்கலாம்.",
				ins.SavingsScenario.Category, ins.SavingsScenario.ReducePct, formatINR(ins.SavingsScenario.SavingsPaise)))
		}
		if ins.UncategorizedCount > 0 {
			lines = append(lines, fmt.Sprintf("வகைப்படுத்தப்பட்ட கவரேஜ்: %.1f%% (%d பதிவுகள் மதிப்பாய்வு தேவை).", ins.CoveragePercent, ins.UncategorizedCount))
		}
		return lines
	}

	lines = append(lines, fmt.Sprintf("Net spend is %s (refunds subtracted: %s; excluded transfers: %s).",
		formatINR(ins.Summary.NetSpendPaise), formatINR(ins.Summary.RefundsPaise), formatINR(ins.Summary.ExcludedDebitsPaise)))
	if len(ins.TopCategories) > 0 {
		top := ins.TopCategories[0]
		lines = append(lines, fmt.Sprintf("Top category is %s at %s (%.1f%% of spending allocated to categories).", top.Category, formatINR(top.Paise), top.Percent))
	}
	if ins.PreviousComparison.HasPrevious {
		dir := "more"
		pct := ins.PreviousComparison.ChangePercent
		if pct < 0 {
			dir = "less"
			pct = -pct
		}
		lines = append(lines, fmt.Sprintf("Net spend is %.1f%% %s than the previous period (%s).", pct, dir, formatINR(ins.PreviousComparison.PreviousNetPaise)))
	}
	if ins.SavingsScenario != nil {
		lines = append(lines, fmt.Sprintf("Savings scenario: %d%% less on %s could free up about %s.",
			ins.SavingsScenario.ReducePct, ins.SavingsScenario.Category, formatINR(ins.SavingsScenario.SavingsPaise)))
	}
	if ins.UncategorizedCount > 0 {
		lines = append(lines, fmt.Sprintf("Categorization coverage is %.1f%% (%d item(s) need review).", ins.CoveragePercent, ins.UncategorizedCount))
	}
	return lines
}

func insightsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	b, err := load()
	if err != nil {
		code := 422
		if err.Error() == "ledger is locked" {
			code = 423
		}
		http.Error(w, err.Error(), code)
		return
	}
	q := r.URL.Query()
	ins := computeInsights(b.Expenses, b.Accounts, q.Get("accountId"), q.Get("from"), q.Get("to"), b.CategoryTypes)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"insights": ins,
		"bullets":  buildDeterministicInsights(ins, q.Get("lang")),
	})
}

func aiInsightsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	var in struct {
		Consent   bool   `json:"consent"`
		Lang      string `json:"lang"`
		AccountID string `json:"accountId"`
		From      string `json:"from"`
		To        string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid insights request", 422)
		return
	}
	if in.Lang != "ta" {
		in.Lang = "en"
	}
	b, err := load()
	if err != nil {
		code := 422
		if err.Error() == "ledger is locked" {
			code = 423
		}
		http.Error(w, err.Error(), code)
		return
	}
	ins := computeInsights(b.Expenses, b.Accounts, in.AccountID, in.From, in.To, b.CategoryTypes)
	offlineBullets := buildDeterministicInsights(ins, in.Lang)
	if !in.Consent || ins.TotalEligibleCount == 0 {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"insights": ins,
			"bullets":  offlineBullets,
			"mode":     "offline",
		})
		return
	}

	// Build minimal aggregate-only payload: NO merchant names, NO raw narrations, NO exact amounts, NO dates.
	type catShare struct {
		Category string  `json:"category"`
		Percent  float64 `json:"percent"`
	}
	var shares []catShare
	for i, c := range ins.TopCategories {
		if i >= 5 {
			break
		}
		label := allowedPurchaseCategories[normMerchant(c.Category)]
		if label == "" {
			label = "Other"
		}
		shares = append(shares, catShare{Category: label, Percent: c.Percent})
	}
	trendStr := "none"
	if ins.PreviousComparison.HasPrevious {
		trendStr = fmt.Sprintf("%.1f%%", ins.PreviousComparison.ChangePercent)
	}
	aggPayload := map[string]any{
		"lang":                in.Lang,
		"topCategories":       shares,
		"previousPeriodTrend": trendStr,
		"coveragePercent":     ins.CoveragePercent,
		"uncategorizedCount":  ins.UncategorizedCount,
		"insightIds":          []string{"top_category", "savings_scenario", "coverage"},
	}

	bullets, err := callSarvamExplainInsights(r, aggPayload, ins, in.Lang)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"insights": ins,
			"bullets":  offlineBullets,
			"mode":     "offline",
			"warning":  err.Error(),
		})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"insights": ins,
		"bullets":  bullets,
		"mode":     "sarvam",
	})
}

func callSarvamExplainInsights(r *http.Request, aggPayload map[string]any, ins InsightsResult, lang string) ([]string, error) {
	aggJSON, _ := json.Marshal(aggPayload)
	langName := "English"
	if lang == "ta" {
		langName = "Tamil"
	}
	prompt := fmt.Sprintf(`Explain spending patterns in %s using ONLY the aggregate category percentages provided.
Write one short sentence per item. top_category must name the largest category and {{TOP_AMOUNT}}. savings_scenario must describe a hypothetical 10%% reduction saving {{SAVINGS_AMOUNT}}. Omit coverage, percentages other than 10%% and trends. Use placeholders {{NET_SPEND}}, {{TOP_AMOUNT}}, {{SAVINGS_AMOUNT}} instead of inventing numbers. Never guarantee savings.
Return JSON only: {"items":[{"id":"top_category","text":"..."},{"id":"savings_scenario","text":"..."}]}`, langName)

	body, _ := json.Marshal(map[string]any{
		"model": "sarvam-105b",
		"messages": []map[string]string{
			{"role": "system", "content": prompt},
			{"role": "user", "content": string(aggJSON)},
		},
	})
	req, err := http.NewRequestWithContext(r.Context(), "POST", apiBase+"/v2/chat/completions", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	var out struct {
		Choices []struct{ Message struct{ Content string } }
	}
	if err := call(req, &out); err != nil {
		return nil, err
	}
	if len(out.Choices) == 0 {
		return nil, errors.New("empty Sarvam insights response")
	}
	raw := strings.TrimSpace(out.Choices[0].Message.Content)
	raw = strings.TrimPrefix(raw, "```json")
	raw = strings.TrimPrefix(raw, "```")
	raw = strings.TrimSuffix(raw, "```")
	raw = strings.TrimSpace(raw)

	var parsed struct {
		Items []struct {
			ID   string `json:"id"`
			Text string `json:"text"`
		} `json:"items"`
	}
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil || len(parsed.Items) == 0 {
		return nil, errors.New("malformed Sarvam insights JSON")
	}

	topAmt := "₹0"
	if len(ins.TopCategories) > 0 {
		topAmt = formatINR(ins.TopCategories[0].Paise)
	}
	savAmt := "₹0"
	if ins.SavingsScenario != nil {
		savAmt = formatINR(ins.SavingsScenario.SavingsPaise)
	}
	replacer := strings.NewReplacer(
		"{{NET_SPEND}}", formatINR(ins.Summary.NetSpendPaise),
		"{{TOP_AMOUNT}}", topAmt,
		"{{SAVINGS_AMOUNT}}", savAmt,
		"{{COVERAGE}}", fmt.Sprintf("%.1f%%", ins.CoveragePercent),
	)
	validIDs := map[string]bool{"top_category": true, "savings_scenario": true, "coverage": true}
	var bullets []string
	seen := map[string]bool{}
	for _, it := range parsed.Items {
		if seen[it.ID] || (it.ID == "savings_scenario" && ins.SavingsScenario == nil) {
			continue
		}
		seen[it.ID] = true
		if !validIDs[it.ID] || strings.TrimSpace(it.Text) == "" {
			continue
		}
		if it.ID == "savings_scenario" && (!strings.Contains(it.Text, "{{SAVINGS_AMOUNT}}") || !strings.Contains(it.Text, "10") || strings.Contains(it.Text, "{{COVERAGE}}")) {
			continue
		}
		if it.ID == "top_category" && (len(ins.TopCategories) == 0 || !strings.Contains(it.Text, "{{TOP_AMOUNT}}")) {
			continue
		}
		if it.ID == "top_category" && (strings.ContainsAny(it.Text, "0123456789%") || strings.Contains(it.Text, "{{COVERAGE}}")) {
			lines := buildDeterministicInsights(ins, lang)
			if len(lines) > 1 {
				bullets = append(bullets, lines[1])
			}
			continue
		}
		bullets = append(bullets, replacer.Replace(strings.TrimSpace(it.Text)))
	}
	if len(bullets) == 0 {
		return nil, errors.New("no valid insight items returned")
	}
	return bullets, nil
}
