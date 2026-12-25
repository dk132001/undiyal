package main

import (
	"fmt"
	"testing"
)

func TestCalendarAndSignals(t *testing.T) {
	var rs []Expense
	add := func(date string, p int64) {
		rs = append(rs, Expense{ID: fmt.Sprint(len(rs)), Item: "Example", AccountID: "a", Direction: "debit", Category: "Hobbies", Date: date, Paise: p})
	}
	add("2020-01-01", 10000)
	add("2020-01-20", 10000)
	add("2020-02-01", 10000)
	add("2020-02-29", 10000)
	add("2020-03-01", 10000)
	run := func(kind string) InsightsResult {
		return computeInsights(rs, nil, "a", "2020-03-01", "2020-03-31", map[string]string{"Hobbies": kind})
	}
	one := run("Flexible")
	if one.PreviousComparison.PreviousNetPaise != 20000 || len(one.Recurring) != 1 || one.SavingsScenario != nil {
		t.Fatalf("calendar, recurrence or one-off failure: %+v", one)
	}
	add("2020-03-08", 12000)
	add("2020-03-10", 100000)
	d := run("Flexible")
	if len(d.Alerts) != 1 || d.Alerts[0].Baseline != 10000 || d.SavingsScenario == nil || d.SavingsScenario.SavingsPaise != 2200 {
		t.Fatalf("unexpected signals %+v", d)
	}
	if run("Fixed").SavingsScenario != nil || run("Essential").SavingsScenario != nil {
		t.Fatal("suggested an essential cut")
	}
	rs[4].NeedsReview = true
	if run("Flexible").SavingsScenario != nil {
		t.Fatal("suggested unconfirmed payments")
	}
}
