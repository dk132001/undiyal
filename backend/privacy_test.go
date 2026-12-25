package main

import "testing"

func TestMerchantPrivacy(t *testing.T) {
	for _, s := range []string{"RAJ KUMAR", "UPI/DR/123456789/RAJ KUMAR/abc@upi", "Steam"} {
		if hint := extractSafeMerchantHint(s, s, s); hint != "" {
			t.Errorf("unexpected hint %q", hint)
		}
	}
	if safeHintID.MatchString("h31") || safeHintID.MatchString("raj@upi") {
		t.Fatal("unexpected hint ID")
	}
}

func TestMetroMerchant(t *testing.T) {
	for name, want := range map[string]string{"POS/METRO CASH": "Groceries", "Metro Rail": "Travel"} {
		e := Expense{Item: name, Direction: "debit"}
		categorizeExpense(&e, nil)
		if e.Category != want {
			t.Errorf("%s: got %s, want %s", name, e.Category, want)
		}
	}
}

func TestScopedLearning(t *testing.T) {
	var b Batch
	e := Expense{AccountID: "one", Item: "UPI/123/shop@ok/tea", Category: "Dining"}
	learnCorrection(&b, e)
	for _, acct := range []string{"one", "two"} {
		x := Expense{AccountID: acct, Item: "UPI/999/shop@ok/anything"}
		categorizeExpense(&x, b.Rules)
		if (x.Category == "Dining") != (acct == "one") {
			t.Fatal(acct, x.Category)
		}
	}
}
