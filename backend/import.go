package main

import (
	"encoding/csv"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var amountPattern = regexp.MustCompile(`^([+-]?)([0-9]+)(?:\.([0-9]{1,2}))?$`)
var trailingMarker = regexp.MustCompile(`(?i)\s*\(?(dr|cr)\)?\.?$`)

func money(s string) int64 {
	p, _ := moneyWithMarker(s)
	return p
}

func moneyWithMarker(s string) (int64, string) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, ""
	}
	marker := ""
	if m := trailingMarker.FindStringSubmatch(s); m != nil {
		marker = strings.ToLower(m[1])
		s = strings.TrimSpace(s[:len(s)-len(m[0])])
	}
	negative := false
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")") && len(s) > 2 {
		negative = true
		s = s[1 : len(s)-1]
	}
	s = strings.NewReplacer(",", "", "₹", "", "INR", "", "RS.", "", "RS", "", " ", "").Replace(strings.ToUpper(s))
	m := amountPattern.FindStringSubmatch(s)
	if m == nil {
		return 0, marker
	}
	whole, err := strconv.ParseInt(m[2], 10, 32)
	if err != nil {
		return 0, marker
	}
	cents, _ := strconv.ParseInt((m[3] + "00")[:2], 10, 64)
	p := whole*100 + cents
	if negative || m[1] == "-" {
		return -p, marker
	}
	return p, marker
}

func dateISO(s string) string {
	return dateISOWithOrder(s, "DMY")
}

func dateISOWithOrder(s, order string) string {
	s = strings.TrimSpace(s)
	dmy := []string{
		"2006-01-02", "2006/01/02", "2006.01.02",
		"2006-01-02 15:04:05", "2006-01-02 15:04",
		"2/1/2006", "2-1-2006", "2.1.2006", "2/1/06", "2-1-06", "2.1.06",
		"2/1/2006 15:04:05", "2-1-2006 15:04:05", "2/1/2006 15:04", "2-1-2006 15:04",
		"2 Jan 2006", "2-Jan-2006", "2/Jan/2006", "2-Jan-06", "2/Jan/06", "2 Jan 06",
	}
	mdy := []string{
		"2006-01-02", "2006/01/02", "2006.01.02",
		"2006-01-02 15:04:05", "2006-01-02 15:04",
		"1/2/2006", "1-2-2006", "1.2.2006", "1/2/06", "1-2-06", "1.2.06",
		"1/2/2006 15:04:05", "1-2-2006 15:04:05", "1/2/2006 15:04", "1-2-2006 15:04",
		"2 Jan 2006", "2-Jan-2006", "2/Jan/2006", "2-Jan-06", "2/Jan/06", "2 Jan 06",
	}
	layouts := dmy
	if strings.EqualFold(order, "MDY") {
		layouts = mdy
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return ""
}

var slashDashDate = regexp.MustCompile(`^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})`)

func isAmbiguousDate(s string) bool {
	m := slashDashDate.FindStringSubmatch(strings.TrimSpace(s))
	if m == nil {
		return false
	}
	a, _ := strconv.Atoi(m[1])
	b, _ := strconv.Atoi(m[2])
	return a >= 1 && a <= 12 && b >= 1 && b <= 12 && a != b
}

var labels = map[string]string{
	"date": "date", "transactiondate": "date", "txndate": "date", "valuedate": "date", "valuedt": "date",
	"trandate": "date", "postdate": "date", "postingdate": "date",
	"description": "item", "narration": "item", "particulars": "item", "transactionremarks": "item", "remarks": "item",
	"merchant": "item", "paidto": "item", "item": "item", "details": "item", "transactiondetails": "item",
	"withdrawalamt": "debit", "withdrawalamount": "debit", "withdrawalamountinr": "debit", "withdrawalamtinr": "debit",
	"withdrawal": "debit", "withdrawals": "debit", "withdrawaldr": "debit",
	"debit": "debit", "debitamount": "debit", "debitamountinr": "debit", "debitamt": "debit", "debitamtinr": "debit",
	"debitinr": "debit", "debitrs": "debit", "dr": "debit",
	"credit": "credit", "creditamt": "credit", "creditamtinr": "credit", "creditamount": "credit", "creditamountinr": "credit",
	"creditinr": "credit", "creditrs": "credit", "cr": "credit",
	"deposit": "credit", "deposits": "credit", "depositamt": "credit", "depositamtinr": "credit",
	"depositamount": "credit", "depositamountinr": "credit", "depositcr": "credit",
	"amount": "amount", "amountinr": "amount", "amountrs": "amount", "amt": "amount",
	"transactionamount": "amount", "txnamount": "amount", "category": "category", "tag": "category",
	"type": "type", "transactiontype": "type", "txntype": "type", "drcr": "type", "crdr": "type",
	"debitcredit": "type", "creditdebit": "type", "indicator": "type",
	"ref": "ref", "refno": "ref", "refnochequeno": "ref", "chqrefno": "ref",
	"chequenumber": "ref", "chqno": "ref", "utr": "ref", "referenceno": "ref",
	"reference": "ref", "transactionid": "ref", "txnid": "ref",
	"balance": "balance", "closingbalance": "balance", "bal": "balance", "balanceinr": "balance",
}
var nonLetter = regexp.MustCompile("[^a-z]")

func columns(row []string) map[string]int {
	c := map[string]int{}
	for i, h := range row {
		key := labels[nonLetter.ReplaceAllString(strings.ToLower(h), "")]
		if _, ok := c[key]; !ok && key != "" {
			c[key] = i
		}
	}
	return c
}

func summarizeRow(row []string) string {
	var parts []string
	for _, cell := range row {
		cell = strings.TrimSpace(cell)
		if cell != "" {
			parts = append(parts, cell)
		}
	}
	raw := strings.Join(parts, " | ")
	if len(raw) > 120 {
		return raw[:117] + "..."
	}
	return raw
}

type ImportOptions struct {
	AccountID     string
	DateOrder     string
	AllowUnsigned bool
	Source        string
	HasOpening    bool
	OpeningPaise  int64
	HasClosing    bool
	ClosingPaise  int64
}

func statement(r *http.Request) (Batch, error) {
	rd := csv.NewReader(r.Body)
	rd.FieldsPerRecord = -1
	rows, err := rd.ReadAll()
	if err != nil {
		return Batch{}, errors.New("invalid CSV or file too large")
	}
	q := r.URL.Query()
	opts := ImportOptions{
		AccountID:     q.Get("accountId"),
		DateOrder:     q.Get("dateOrder"),
		AllowUnsigned: q.Get("allowUnsigned") == "1",
		Source:        q.Get("source"),
	}
	if v := q.Get("openingPaise"); v != "" {
		if p, err := strconv.ParseInt(v, 10, 64); err == nil {
			opts.HasOpening = true
			opts.OpeningPaise = p
		}
	}
	if v := q.Get("closingPaise"); v != "" {
		if p, err := strconv.ParseInt(v, 10, 64); err == nil {
			opts.HasClosing = true
			opts.ClosingPaise = p
		}
	}
	return parseStatementRows(rows, opts)
}

func parseStatementRows(rows [][]string, opts ImportOptions) (Batch, error) {
	if opts.AccountID == "" {
		opts.AccountID = "default"
	}
	if opts.DateOrder == "" {
		opts.DateOrder = "DMY"
	}
	if opts.Source == "" {
		opts.Source = "csv"
	}
	b := Batch{Expenses: []Expense{}}
	for i, row := range rows {
		col := columns(row)
		_, item := col["item"]
		_, date := col["date"]
		_, debit := col["debit"]
		_, amount := col["amount"]
		if !item || !date || !(debit || amount) {
			continue
		}
		headerRow := i + 1
		dataRows := rows[i+1:]
		signed := false
		hasMarker := false
		for _, line := range dataRows {
			if idx, ok := col["amount"]; ok && idx < len(line) {
				p, marker := moneyWithMarker(line[idx])
				if p < 0 {
					signed = true
				}
				if marker != "" {
					hasMarker = true
				}
			}
		}
		var signedSum, firstSigned int64
		var firstBal, lastBal int64
		var hasFirstBal, hasLastBal bool
		for offset, line := range dataRows {
			if dIdx, ok := col["date"]; ok && dIdx < len(line) && isAmbiguousDate(line[dIdx]) {
				b.AmbiguousDates = true
			}
			e, reason := parseRowWithOptions(line, col, signed, opts)
			if bIdx, ok := col["balance"]; ok && bIdx < len(line) && reason != "blank row" {
				if bp := money(line[bIdx]); bp != 0 || strings.TrimSpace(line[bIdx]) == "0" || strings.TrimSpace(line[bIdx]) == "0.00" {
					if !hasFirstBal && reason == "" {
						// First row's closing balance = opening + firstSigned => opening = firstBal - firstSigned
						firstBal = bp
						firstSigned = -e.Paise
						hasFirstBal = true
					} else if !hasFirstBal && reason == "credit/deposit entry" && e.Paise > 0 {
						firstBal = bp
						firstSigned = e.Paise
						hasFirstBal = true
					}
					if reason == "" || (reason == "credit/deposit entry" && e.Paise > 0) {
						lastBal = bp
						hasLastBal = true
					}
				}
			}
			if reason == "credit/deposit entry" && e.Paise > 0 {
				e.Direction = "credit"
				signedSum += e.Paise
				if strings.TrimSpace(e.Category) == "" || e.Category == "Other" {
					if strings.Contains(strings.ToLower(e.Item), "refund") {
						e.Category = "Refund"
					} else {
						e.Category = "Income"
					}
				}
				b.Credits = append(b.Credits, e)
				b.Skipped++
				if len(b.SkippedRows) < 25 {
					b.SkippedRows = append(b.SkippedRows, SkippedRow{
						Row:    headerRow + offset + 1,
						Raw:    summarizeRow(line),
						Reason: reason,
					})
				}
				continue
			}
			if reason != "" || e.Paise == 0 {
				b.Skipped++
				if len(b.SkippedRows) < 25 {
					b.SkippedRows = append(b.SkippedRows, SkippedRow{
						Row:    headerRow + offset + 1,
						Raw:    summarizeRow(line),
						Reason: reason,
					})
				}
				continue
			}
			signedSum -= e.Paise
			b.Expenses = append(b.Expenses, e)
		}
		if !debit && !signed && !hasMarker {
			if _, typed := col["type"]; !typed && len(b.Expenses) > 0 {
				if opts.AllowUnsigned {
					b.Warnings = append(b.Warnings, "Untyped positive amounts treated as expenses per your selection.")
				} else {
					b.Warnings = append(b.Warnings, "Untyped positive amounts were treated as expenses; verify there are no credits or transfers.")
				}
			}
		}
		if b.AmbiguousDates {
			b.Warnings = append(b.Warnings, "Ambiguous numeric dates (day and month <= 12) detected; verify DMY vs MDY order.")
		}
		// Balance check: opening + signed transactions vs closing before exclusions and deduplication.
		if opts.HasOpening && opts.HasClosing {
			comp := opts.OpeningPaise + signedSum
			diff := comp - opts.ClosingPaise
			status := "verified"
			if diff != 0 {
				status = "mismatch"
			}
			b.BalanceCheck = &BalanceCheck{
				Status:               status,
				OpeningPaise:         opts.OpeningPaise,
				ClosingPaise:         opts.ClosingPaise,
				ComputedClosingPaise: comp,
				DifferencePaise:      diff,
			}
		} else if opts.HasOpening && hasLastBal {
			comp := opts.OpeningPaise + signedSum
			diff := comp - lastBal
			status := "verified"
			if diff != 0 {
				status = "mismatch"
			}
			b.BalanceCheck = &BalanceCheck{
				Status:               status,
				OpeningPaise:         opts.OpeningPaise,
				ClosingPaise:         lastBal,
				ComputedClosingPaise: comp,
				DifferencePaise:      diff,
			}
		} else if hasFirstBal && hasLastBal {
			// Derive the opening balance from the first running balance and its row.
			opening := firstBal - firstSigned
			comp := opening + signedSum
			diff := comp - lastBal
			status := "verified"
			if diff != 0 {
				status = "mismatch"
			}
			b.BalanceCheck = &BalanceCheck{
				Status:               status,
				OpeningPaise:         opening,
				ClosingPaise:         lastBal,
				ComputedClosingPaise: comp,
				DifferencePaise:      diff,
			}
		} else {
			_ = firstBal
			b.BalanceCheck = &BalanceCheck{Status: "missing"}
		}
		if len(b.Expenses) > 0 || len(b.Credits) > 0 {
			if cur, err := load(); err == nil {
				applyRulesToExpenses(b.Expenses, cur.Rules)
				applyRulesToExpenses(b.Credits, cur.Rules)
			} else {
				applyRulesToExpenses(b.Expenses, nil)
				applyRulesToExpenses(b.Credits, nil)
			}
			return b, nil
		}
		break
	}
	return b, errors.New("no debit rows found. Use Date, Description, Debit or Amount columns")
}

func parseRowWithOptions(row []string, col map[string]int, signed bool, opts ImportOptions) (Expense, string) {
	get := func(name string) string {
		if i, ok := col[name]; ok && i < len(row) {
			return strings.TrimSpace(row[i])
		}
		return ""
	}
	if summarizeRow(row) == "" {
		return Expense{}, "blank row"
	}
	e := Expense{
		AccountID:         opts.AccountID,
		Date:              dateISOWithOrder(get("date"), opts.DateOrder),
		Item:              get("item"),
		OriginalNarration: get("item"),
		Reference:         get("ref"),
		Direction:         "debit",
		Source:            opts.Source,
		Category:          get("category"),
	}
	if e.Date == "" {
		return Expense{}, "missing or invalid date"
	}
	if e.Item == "" {
		return Expense{}, "missing description"
	}
	if e.Category == "" {
		e.Category = "Other"
	}
	creditAmt := money(get("credit"))
	var p int64
	if _, hasDebit := col["debit"]; hasDebit {
		var marker string
		p, marker = moneyWithMarker(get("debit"))
		if creditAmt > 0 && p > 0 {
			return Expense{}, "ambiguous row: both debit and credit populated"
		}
		if creditAmt > 0 || marker == "cr" {
			if creditAmt > 0 {
				e.Paise = creditAmt
			} else if p != 0 {
				if p < 0 {
					p = -p
				}
				e.Paise = p
			}
			return e, "credit/deposit entry"
		}
		if p == 0 {
			return Expense{}, "zero or missing debit amount"
		}
	} else {
		if creditAmt > 0 {
			e.Paise = creditAmt
			return e, "credit/deposit entry"
		}
		var marker string
		p, marker = moneyWithMarker(get("amount"))
		typ := strings.ToLower(get("type"))
		if typ == "" && marker != "" {
			typ = marker
		}
		switch typ {
		case "dr", "debit", "d", "withdrawal", "expense":
		case "cr", "credit", "c", "deposit", "refund", "income":
			if p < 0 {
				p = -p
			}
			e.Paise = p
			return e, "credit/deposit entry"
		case "":
			if _, typed := col["type"]; typed {
				return Expense{}, "ambiguous or missing debit/credit type"
			}
			if signed && p > 0 {
				e.Paise = p
				return e, "credit/deposit entry"
			}
		default:
			return Expense{}, "unrecognized transaction type: " + get("type")
		}
		if p == 0 {
			return Expense{}, "zero or missing amount"
		}
	}
	if p < 0 {
		p = -p
	}
	e.Paise = p
	return e, ""
}
