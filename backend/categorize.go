package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
)

var merchantDirectory = map[string]string{
	// Dining & Food
	"swiggy": "Food", "zomato": "Food", "eatfit": "Dining", "box8": "Dining",
	"faasos": "Dining", "behrouz": "Dining", "mcdonald": "Dining", "kfc": "Dining",
	"domino": "Dining", "pizza": "Dining", "burger": "Dining", "subway": "Dining",
	"starbucks": "Dining", "third wave": "Dining", "blue tokai": "Dining", "barista": "Dining",
	"chai": "Food", "tea": "Food", "coffee": "Food", "restaurant": "Dining",
	"bakery": "Food", "hotel": "Dining", "dhaba": "Dining", "biryani": "Dining",
	"haldiram": "Dining", "saravana": "Dining", "udupi": "Dining", "cafe": "Dining",
	// Groceries
	"metro cash": "Groceries",
	"zepto":      "Groceries", "blinkit": "Groceries", "instamart": "Groceries", "bigbasket": "Groceries",
	"dmart": "Groceries", "jiomart": "Groceries", "reliance fresh": "Groceries", "more supermarket": "Groceries",
	"spencer": "Groceries", "ratnadeep": "Groceries", "grocer": "Groceries", "supermarket": "Groceries",
	"kirana": "Groceries", "milk": "Groceries", "nandini": "Groceries", "amul": "Groceries",
	"country delight": "Groceries", "licious": "Groceries", "freshtohome": "Groceries",
	// Travel & Commute
	"uber": "Travel", "ola": "Travel", "rapido": "Travel", "namma yatri": "Travel",
	"blusmart": "Travel", "irctc": "Travel", "metro": "Travel", "bmtc": "Travel",
	"makemytrip": "Travel", "goibibo": "Travel", "cleartrip": "Travel", "easemytrip": "Travel",
	"indigo": "Travel", "air india": "Travel", "vistara": "Travel", "akasa": "Travel",
	"redbus": "Travel", "abhibus": "Travel", "fastag": "Travel", "nhai": "Travel",
	"toll": "Travel", "parking": "Travel", "railway": "Travel", "yulu": "Travel",
	// Fuel
	"indianoil": "Fuel", "bpcl": "Fuel", "hpcl": "Fuel", "petrol": "Fuel",
	"diesel": "Fuel", "shell": "Fuel", "nayara": "Fuel", "cng": "Fuel",
	// Bills & Utilities
	"airtel": "Bills", "jio": "Bills", "vodafone": "Bills", "bsnl": "Bills",
	"bescom": "Bills", "tneb": "Bills", "tata power": "Bills", "adani electricity": "Bills",
	"mahavitaran": "Bills", "bwssb": "Bills", "electricity": "Bills", "water bill": "Bills",
	"indane": "Bills", "bharatgas": "Bills", "hp gas": "Bills", "mahanagar gas": "Bills",
	"broadband": "Bills", "act fibernet": "Bills", "hathway": "Bills", "tata play": "Bills",
	"recharge": "Bills", "postpaid": "Bills", "property tax": "Bills",
	// Health & Pharmacy
	"apollo": "Health", "pharmeasy": "Health", "1mg": "Health", "medplus": "Health",
	"netmeds": "Health", "pharmacy": "Health", "practo": "Health", "hospital": "Health",
	"clinic": "Health", "diagnostic": "Health", "lal path": "Health", "thyrocare": "Health",
	"lenskart": "Health", "dental": "Health", "cultfit": "Health", "cult.fit": "Health",
	// Entertainment & Subscriptions
	"netflix": "Entertainment", "spotify": "Entertainment", "hotstar": "Entertainment",
	"prime video": "Entertainment", "youtube": "Entertainment", "bookmyshow": "Entertainment",
	"pvr": "Entertainment", "inox": "Entertainment", "sonyliv": "Entertainment", "zee5": "Entertainment",
	"audible": "Entertainment", "kindle": "Entertainment", "google one": "Bills", "icloud": "Bills",
	// Shopping
	"amazon": "Shopping", "flipkart": "Shopping", "myntra": "Shopping", "ajio": "Shopping",
	"nykaa": "Shopping", "meesho": "Shopping", "tatacliq": "Shopping", "croma": "Shopping",
	"reliance digital": "Shopping", "vijay sales": "Shopping", "decathlon": "Shopping", "ikea": "Shopping",
	"westside": "Shopping", "zudio": "Shopping", "pantaloons": "Shopping", "uniqlo": "Shopping",
	// Education & Personal Care
	"udemy": "Education", "coursera": "Education", "school": "Education", "college": "Education",
	"tuition": "Education", "crossword": "Education",
	"urban company": "Personal Care", "urbanclap": "Personal Care", "salon": "Personal Care", "spa": "Personal Care",
	// Transfers / Credit Bill exclusions
	"credit card bill": "Credit Bill", "cc payment": "Credit Bill", "cred club": "Credit Bill",
	"self transfer": "Self transfer", "own account": "Self transfer",
}

var merchantTokens = regexp.MustCompile("[a-z0-9]+")
var upiHandleRe = regexp.MustCompile(`(?i)[a-z0-9._-]+@[a-z0-9]+`)
var refNoiseRe = regexp.MustCompile(`(?i)\b(upi|imps|neft|rtgs|pos|dr|cr|ref|txnid)\b|\b\d{6,}\b`)

func extractPayeeMemo(raw string) (string, string) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", ""
	}
	// Structured slash/dash UPI narrations: e.g. UPI/DR/123456/SWIGGY/YESB/swiggy@ybl/Lunch
	if strings.Contains(s, "/") || strings.Contains(s, "-") {
		sep := "/"
		if strings.Count(s, "-") > strings.Count(s, "/") {
			sep = "-"
		}
		parts := strings.Split(s, sep)
		var tokens []string
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if p == "" {
				continue
			}
			low := strings.ToLower(p)
			if low == "upi" || low == "dr" || low == "cr" || low == "pos" || low == "imps" || low == "neft" || low == "ach" || low == "emi" {
				continue
			}
			if upiHandleRe.MatchString(p) {
				continue
			}
			isDigits := true
			for _, ch := range p {
				if ch < '0' || ch > '9' {
					isDigits = false
					break
				}
			}
			if isDigits && len(p) >= 4 {
				continue
			}
			// Skip 4-letter bank codes like YESB, HDFC, ICIC, SBIN
			if len(p) == 4 && strings.ToUpper(p) == p {
				continue
			}
			tokens = append(tokens, normMerchant(p))
		}
		if len(tokens) == 1 {
			return tokens[0], ""
		}
		if len(tokens) >= 2 {
			return tokens[0], strings.Join(tokens[1:], " ")
		}
	}
	cleaned := refNoiseRe.ReplaceAllString(upiHandleRe.ReplaceAllString(s, " "), " ")
	return normMerchant(cleaned), ""
}

func categorizeExpense(e *Expense, rules []CategoryRule) {
	if e.OriginalNarration == "" {
		e.OriginalNarration = e.Item
	}
	if e.Payee == "" {
		e.Payee, e.Memo = extractPayeeMemo(e.OriginalNarration)
	}
	if e.Direction == "credit" && (e.Category == "" || e.Category == "Other") {
		if strings.Contains(strings.ToLower(e.OriginalNarration), "refund") {
			e.Category = "Refund"
		} else {
			e.Category = "Income"
		}
		e.NeedsReview = false
		return
	}
	// If already manually categorized (not empty and not Other), preserve manual decision.
	if e.Category != "" && !strings.EqualFold(e.Category, "Other") {
		e.NeedsReview = false
		return
	}

	if key := correctionKey(*e); key != "" {
		for _, r := range rules {
			if r.Payee == key && r.Memo == "" {
				e.Category = r.Category
				e.NeedsReview = false
				return
			}
		}
	}
	payee := normMerchant(e.Payee)
	memo := normMerchant(e.Memo)

	// Priority 2: Payee + Memo rule
	for _, r := range rules {
		if r.Memo != "" && normMerchant(r.Payee) == payee && normMerchant(r.Memo) == memo {
			e.Category = r.Category
			e.NeedsReview = false
			return
		}
	}
	// Priority 3: Payee default rule
	for _, r := range rules {
		if r.Memo == "" && normMerchant(r.Payee) == payee {
			e.Category = r.Category
			e.NeedsReview = false
			return
		}
	}
	// Priority 4: Local UPI & merchant directory (deterministic)
	haystack := " " + strings.Join(merchantTokens.FindAllString(strings.ToLower(e.OriginalNarration+" "+payee+" "+memo), -1), " ") + " "
	var best string
	for kw := range merchantDirectory {
		phrase := strings.Join(merchantTokens.FindAllString(kw, -1), " ")
		if !strings.Contains(haystack, " "+phrase+" ") {
			continue
		}
		if len(kw) > len(best) || (len(kw) == len(best) && kw < best) {
			best = kw
		}
	}
	if best != "" {
		e.Category = merchantDirectory[best]
		e.NeedsReview = false
		return
	}
	e.Category = "Other"
	e.NeedsReview = true
}

func applyRulesToExpenses(expenses []Expense, rules []CategoryRule) {
	for i := range expenses {
		categorizeExpense(&expenses[i], rules)
	}
}

func upsertRule(rules []CategoryRule, payee, memo, category string) []CategoryRule {
	payee = normMerchant(payee)
	memo = normMerchant(memo)
	if payee == "" || strings.TrimSpace(category) == "" {
		return rules
	}
	for i := range rules {
		if normMerchant(rules[i].Payee) == payee && normMerchant(rules[i].Memo) == memo {
			rules[i].Category = strings.TrimSpace(category)
			return rules
		}
	}
	return append(rules, CategoryRule{
		ID:       newID("rule"),
		Payee:    payee,
		Memo:     memo,
		Category: strings.TrimSpace(category),
	})
}

func saveRule(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		ID       string `json:"id"`
		Payee    string `json:"payee"`
		Memo     string `json:"memo"`
		Category string `json:"category"`
		ApplyAll bool   `json:"applyAll"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return b, errors.New("invalid rule payload")
	}
	in.Payee = normMerchant(in.Payee)
	in.Memo = normMerchant(in.Memo)
	in.Category = strings.TrimSpace(in.Category)
	if in.Payee == "" || in.Category == "" {
		return b, errors.New("payee and category are required")
	}
	if in.ID != "" {
		updated := false
		for i := range b.Rules {
			if b.Rules[i].ID == in.ID {
				b.Rules[i].Payee = in.Payee
				b.Rules[i].Memo = in.Memo
				b.Rules[i].Category = in.Category
				updated = true
				break
			}
		}
		if !updated {
			b.Rules = upsertRule(b.Rules, in.Payee, in.Memo, in.Category)
		}
	} else {
		b.Rules = upsertRule(b.Rules, in.Payee, in.Memo, in.Category)
	}
	if in.ApplyAll {
		for i := range b.Expenses {
			if b.Expenses[i].NeedsReview || strings.EqualFold(b.Expenses[i].Category, "Other") {
				categorizeExpense(&b.Expenses[i], b.Rules)
			}
		}
	}
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func deleteRule(r *http.Request) (Batch, error) {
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
		return b, errors.New("missing rule id")
	}
	for i, rule := range b.Rules {
		if rule.ID == in.ID {
			b.Rules = append(b.Rules[:i], b.Rules[i+1:]...)
			if err := writeLedger(&b); err != nil {
				return b, err
			}
			return b, nil
		}
	}
	return b, errors.New("rule not found")
}

func correctionKey(e Expense) string {
	if e.Direction == "credit" {
		return ""
	}
	raw := normMerchant(e.OriginalNarration)
	if raw == "" {
		raw = normMerchant(e.Item)
	}
	if raw == "" {
		return ""
	}
	acct := e.AccountID
	if acct == "" {
		acct = "default"
	}
	id := "exact:" + raw
	parts := strings.Split(raw, "/")
	if len(parts) > 3 && parts[0] == "upi" && parts[1] != "dr" && parts[1] != "cr" && stableVendor.MatchString(parts[3]) && !strings.Contains(parts[3], "@") {
		switch parts[3] {
		case "phonepe", "paytm", "bharatpe", "merchant", "googlepay", "payment", "razorpay":
		default:
			id = "vendor:" + parts[3]
		}
	}
	if len(parts) > 1 && (parts[0] == "pos" || parts[0] == "vps" || parts[0] == "vin" || parts[0] == "ips") && stableVendor.MatchString(parts[1]) {
		id = "card:" + parts[1]
	}

	if m := upiHandleRe.FindString(raw); m != "" && !strings.HasPrefix(m, "paytm@") && !strings.HasPrefix(m, "upi@") && !strings.HasPrefix(m, "phonepe@") && !strings.HasPrefix(m, "merchant@") {
		id = "upi:" + m
	}
	return normMerchant("account:" + acct + "|" + id)
}
func learnCorrection(b *Batch, e Expense) {
	if key := correctionKey(e); key != "" && !strings.EqualFold(e.Category, "Other") && !e.NeedsReview {
		b.Rules = upsertRule(b.Rules, key, "", e.Category)
	}
}

var stableVendor = regexp.MustCompile(`^[a-z][a-z0-9._ -]{4,60}$`)

func setMerchantCategory(r *http.Request) (Batch, error) {
	type selection struct {
		Key, Category string
		IDs           []string
	}
	var in struct {
		selection
		Selections []selection
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return Batch{}, err
	}
	if len(in.Selections) == 0 {
		in.Selections = []selection{in.selection}
	}
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return Batch{}, err
	}
	byID := map[string]int{}
	for i, e := range b.Expenses {
		byID[e.ID] = i
	}
	seen := map[string]bool{}
	for _, change := range in.Selections {
		c := strings.TrimSpace(change.Category)
		if c == "" || len(c) > 180 || strings.EqualFold(c, "Other") || change.Key == "" || seen[change.Key] || len(change.IDs) == 0 {
			return Batch{}, errors.New("Choose a valid merchant and category")
		}
		seen[change.Key] = true
		for _, id := range change.IDs {
			i, ok := byID[id]
			if !ok || id == "" {
				return Batch{}, errors.New("Refresh merchant list")
			}
			e := &b.Expenses[i]
			if correctionKey(*e) != change.Key || e.DeletedAt != "" || (!e.NeedsReview && !strings.EqualFold(e.Category, "Other")) {
				return Batch{}, errors.New("Merchant list changed. Refresh and retry.")
			}
			e.Category = c
			e.NeedsReview = false
		}
		b.Rules = upsertRule(b.Rules, change.Key, "", c)
	}
	if len(b.UndoStack) > 0 {
		b.UndoStack[len(b.UndoStack)-1].EditedSince = true
	}
	return b, writeLedger(&b)
}
