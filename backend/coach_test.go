package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGoalPersistence(t *testing.T) {
	t.Chdir(t.TempDir())
	post := func(body string) error {
		_, err := savingsGoal(httptest.NewRequest("POST", "/api/goals", strings.NewReader(body)))
		return err
	}
	if err := post(`{"scope":"all","goal":{"name":"Trip","target":500000,"saved":150000}}`); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{`{"scope":"all","goal":{"name":"Trip","target":-1}}`, `{"scope":"unknown","goal":{"name":"Trip","target":100}}`} {
		if post(bad) == nil {
			t.Fatal("invalid goal accepted")
		}
	}
	b, err := savingsGoal(httptest.NewRequest("GET", "/api/goals", nil))
	if err != nil || b.Goals["all"].Saved != 150000 || b.Goals["all"].Target != 500000 {
		t.Fatal(err, b.Goals)
	}
}
func TestCoachRequiresConsent(t *testing.T) {
	if _, err := coach(httptest.NewRequest("POST", "/api/coach", strings.NewReader(`{"text":"food"}`))); err == nil {
		t.Fatal("consent required")
	}
}
