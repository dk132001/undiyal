package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
)

var alertAmtRe = regexp.MustCompile(`(?i)(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)`)
var alertUtrRe = regexp.MustCompile(`(?i)(?:utr|ref(?:\s*no\.?)?|upi\s*ref)\s*[:#-]?\s*([A-Za-z0-9]{6,24})`)
var alertDateRe = regexp.MustCompile(`(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}-[A-Za-z]{3}-\d{2,4})`)
var alertMerchantRe = regexp.MustCompile(`(?i)\b(?:at|to|towards|info[:\s]+)\s+([A-Za-z0-9 ._-]{2,40})`)

func parseBankAlertText(text, accountID string) (BankAlert, error) {
	raw := strings.TrimSpace(text)
	if raw == "" {
		return BankAlert{}, errors.New("paste a bank or UPI alert message")
	}
	if accountID == "" {
		accountID = "default"
	}
	mAmt := alertAmtRe.FindStringSubmatch(raw)
	if mAmt == nil {
		return BankAlert{}, errors.New("could not find an INR amount in the alert")
	}
	p := money(mAmt[1])
	if p <= 0 {
		return BankAlert{}, errors.New("invalid alert amount")
	}
	low := strings.ToLower(raw)
	dir := "debit"
	if strings.Contains(low, "credited") || strings.Contains(low, "received") || strings.Contains(low, "deposited") {
		dir = "credit"
	}
	utr := ""
	if mUtr := alertUtrRe.FindStringSubmatch(raw); mUtr != nil {
		utr = mUtr[1]
	}
	date := nowIST().Format("2006-01-02")
	if mDate := alertDateRe.FindStringSubmatch(raw); mDate != nil {
		if iso := dateISO(mDate[1]); iso != "" {
			date = iso
		}
	}
	item := "UPI / Bank Alert"
	if mMerch := alertMerchantRe.FindStringSubmatch(raw); mMerch != nil {
		cleaned := strings.TrimSpace(strings.Split(mMerch[1], " on ")[0])
		cleaned = strings.TrimSpace(strings.Split(cleaned, " Ref")[0])
		cleaned = strings.TrimSpace(strings.Split(cleaned, " UTR")[0])
		if cleaned != "" {
			item = cleaned
		}
	}
	return BankAlert{
		ID:        newID("alrt"),
		AccountID: accountID,
		Date:      date,
		Item:      item,
		Direction: dir,
		Paise:     p,
		UTR:       utr,
		RawText:   raw,
	}, nil
}

func parseAlertHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	var in struct {
		Text      string `json:"text"`
		AccountID string `json:"accountId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid alert payload", 422)
		return
	}
	alert, err := parseBankAlertText(in.Text, in.AccountID)
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(alert)
}

func saveBudget(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in struct {
		Key   string `json:"key"`
		Paise int64  `json:"paise"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.Key) == "" {
		return b, errors.New("invalid budget payload")
	}
	if in.Paise < 0 {
		return b, errors.New("budget must be zero or positive")
	}
	if b.Budgets == nil {
		b.Budgets = map[string]int64{}
	}
	if in.Paise == 0 {
		delete(b.Budgets, in.Key)
	} else {
		b.Budgets[in.Key] = in.Paise
	}
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func saveAlert(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	var in BankAlert
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return b, errors.New("invalid alert")
	}
	if in.Paise <= 0 || strings.TrimSpace(in.Item) == "" {
		return b, errors.New("alert needs item and positive amount")
	}
	if in.AccountID == "" {
		in.AccountID = "default"
	}
	if in.Direction != "credit" {
		in.Direction = "debit"
	}
	if in.ID == "" {
		in.ID = newID("alrt")
	}
	b.Alerts = append([]BankAlert{in}, b.Alerts...)
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func matchAlerts(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return b, err
	}
	usedTx := map[string]bool{}
	for _, a := range b.Alerts {
		if a.MatchedTx != "" {
			usedTx[a.MatchedTx] = true
		}
	}
	for i := range b.Alerts {
		a := &b.Alerts[i]
		if a.MatchedTx != "" {
			continue // Never match an alert more than once.
		}
		for j := range b.Expenses {
			tx := &b.Expenses[j]
			if usedTx[tx.ID] || tx.MatchedAlertID != "" || tx.AccountID != a.AccountID || tx.Direction != a.Direction || tx.Paise != a.Paise {
				continue
			}
			utrMatch := a.UTR != "" && tx.Reference != "" && strings.EqualFold(strings.TrimSpace(a.UTR), strings.TrimSpace(tx.Reference))
			dateMatch := tx.Date == a.Date
			if utrMatch || (dateMatch && a.UTR == "") {
				a.MatchedTx = tx.ID
				tx.MatchedAlertID = a.ID
				usedTx[tx.ID] = true
				break
			}
		}
	}
	if err := writeLedger(&b); err != nil {
		return b, err
	}
	return b, nil
}

func deleteAlert(r *http.Request) (Batch, error) {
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
		return b, errors.New("missing alert id")
	}
	for i, a := range b.Alerts {
		if a.ID == in.ID {
			b.Alerts = append(b.Alerts[:i], b.Alerts[i+1:]...)
			if err := writeLedger(&b); err != nil {
				return b, err
			}
			return b, nil
		}
	}
	return b, errors.New("alert not found")
}
