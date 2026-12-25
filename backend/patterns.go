package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"
)

type Pattern struct {
	Label    string `json:"label"`
	Amount   int64  `json:"amount"`
	Baseline int64  `json:"baseline"`
	Date     string `json:"date"`
	Count    int    `json:"count"`
}

func median(values []int64) int64 {
	a := append([]int64(nil), values...)
	sort.Slice(a, func(i, j int) bool { return a[i] < a[j] })
	return (a[(len(a)-1)/2] + a[len(a)/2]) / 2
}

func patterns(expenses []Expense, acct, from, to string) ([]Pattern, []Pattern) {
	var recurring, alerts []Pattern
	start, err := time.Parse("2006-01-02", from)
	if err != nil || start.Day() != 1 || start.AddDate(0, 1, -1).Format("2006-01-02") != to {
		return recurring, alerts
	}
	cutoff := start.AddDate(0, -3, 0).Format("2006-01-02")
	prior := map[string][]int64{}
	groups := map[string][]Expense{}
	for _, e := range expenses {
		if e.Date < cutoff || e.Date > to || e.Direction == "credit" || isExcludedCategory(e.Category) || e.DeletedAt != "" || (acct != "all" && e.AccountID != acct) || len(e.Date) != 10 {
			continue
		}
		k := correctionKey(e)
		if k == "" {
			continue
		}
		groups[k] = append(groups[k], e)
		if e.Date < from && !e.NeedsReview && e.Category != "Other" {
			prior[e.AccountID+"|"+e.Category] = append(prior[e.AccountID+"|"+e.Category], e.Paise)
		}
	}
	for _, g := range groups {
		var history []int64
		for _, e := range g {
			if e.Date < from {
				history = append(history, e.Paise)
			}
		}
		sort.Slice(g, func(i, j int) bool { return g[i].Date < g[j].Date })
		found := false
		for _, e := range g {
			if e.Date < from {
				continue
			}
			label := e.Payee
			if label == "" {
				label = e.Item
			}
			p := Pattern{Label: label, Amount: e.Paise, Date: e.Date}
			sample := history
			if len(sample) < 3 && !e.NeedsReview && e.Category != "Other" {
				sample = prior[e.AccountID+"|"+e.Category]
				p.Label = e.Category
			}
			if len(sample) >= 3 {
				m := median(sample)
				if e.Paise >= 3*m && e.Paise-m >= 50000 {
					p.Baseline = m
					p.Count = len(sample)
					alerts = append(alerts, p)
				}
			}
			if found {
				continue
			}
			day, _ := time.Parse("2006-01-02", e.Date)
			matches := []int64{}
			for offset := 1; offset <= 3; offset++ {
				target := start.AddDate(0, -offset, 0).Format("2006-01")
				best := int64(0)
				for _, old := range g {
					if old.Date[:7] != target {
						continue
					}
					t, _ := time.Parse("2006-01-02", old.Date)
					delta := t.Day() - day.Day()
					if delta >= -5 && delta <= 5 && old.Paise*100 >= 85*e.Paise && old.Paise*100 <= 115*e.Paise {
						best = old.Paise
						break
					}
				}
				if best == 0 {
					break
				}
				matches = append(matches, best)
			}
			if len(matches) >= 2 {
				recurring = append(recurring, Pattern{label, e.Paise, median(matches), e.Date, len(matches) + 1})
				found = true
			}
		}
	}
	for _, list := range [][]Pattern{alerts, recurring} {
		sort.Slice(list, func(i, j int) bool {
			if list[i].Amount == list[j].Amount {
				return list[i].Label < list[j].Label
			}
			return list[i].Amount > list[j].Amount
		})
	}
	return recurring, alerts
}

func customCategory(r *http.Request) (Batch, error) {
	var in struct{ Name, Kind string }
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		return Batch{}, errors.New("Invalid category")
	}
	name := strings.Join(strings.Fields(in.Name), " ")
	if name == "" || len([]rune(name)) > 40 || isExcludedCategory(name) || (in.Kind != "Flexible" && in.Kind != "Essential" && in.Kind != "Fixed") {
		return Batch{}, errors.New("Choose a name and type")
	}
	for _, v := range strings.Split("other|income|refund|cashback|salary|interest|transfer|cash|overall|__proto__|constructor|prototype", "|") {
		if strings.EqualFold(name, v) {
			return Batch{}, errors.New("Reserved category name")
		}
	}
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return Batch{}, err
	}
	if b.CategoryTypes == nil {
		b.CategoryTypes = map[string]string{}
	}
	for existing := range b.CategoryTypes {
		if strings.EqualFold(name, existing) {
			name = existing
		}
	}
	for _, e := range b.Expenses {
		if strings.EqualFold(e.Category, name) {
			name = e.Category
			break
		}
	}
	b.CategoryTypes[name] = in.Kind
	return b, writeLedger(&b)
}
