package main

import (
	"encoding/json"
	"net/http"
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

func TestCoachRoutesMultilingualQuestion(t *testing.T) {
	t.Setenv("SARVAM_API_KEY", "test-key")
	var got struct {
		Model    string
		Messages []struct{ Role, Content string }
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v2/chat/completions" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		json.NewDecoder(r.Body).Decode(&got)
		w.Write([]byte(`{"choices":[{"message":{"content":"Here: {\"intent\":\"largest\",\"period\":\"selected\",\"category\":\"\"}"}}]}`))
	}))
	old := apiBase
	apiBase = srv.URL
	defer func() { apiBase = old }()
	b, err := coach(httptest.NewRequest("POST", "/api/coach", strings.NewReader(`{"text":"सबसे ज़्यादा खर्च कहाँ हुआ?","consent":true}`)))
	if err != nil || b.Transcript != `{"intent":"largest","period":"selected","category":""}` {
		t.Fatal(err, b.Transcript)
	}
	if got.Model != "sarvam-105b" || !strings.Contains(got.Messages[0].Content, "Hindi") || got.Messages[1].Content != "सबसे ज़्यादा खर्च कहाँ हुआ?" {
		t.Fatalf("unexpected routing payload: %+v", got)
	}
}

func TestCoachSpeaksInIndianLanguages(t *testing.T) {
	t.Setenv("SARVAM_API_KEY", "test-key")
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/text-to-speech" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		got = nil
		json.NewDecoder(r.Body).Decode(&got)
		w.Write([]byte(`{"audios":["QUJD"]}`))
	}))
	old := apiBase
	apiBase = srv.URL
	defer func() { apiBase = old }()
	for code, want := range speechLanguages {
		b, err := coach(httptest.NewRequest("POST", "/api/coach/speak", strings.NewReader(`{"text":"Net spending was ₹42,010.00.","lang":"`+code+`","consent":true}`)))
		if err != nil || b.Transcript != "QUJD" {
			t.Fatalf("%s: %v %q", code, err, b.Transcript)
		}
		if got["target_language_code"] != want || got["model"] != "bulbul:v3" || got["speaker"] != "priya" || got["text"] != "Net spending was ₹42,010.00." {
			t.Fatalf("%s: unexpected speech payload %+v", code, got)
		}
	}
	if _, err := coach(httptest.NewRequest("POST", "/api/coach/speak", strings.NewReader(`{"text":"x","lang":"xx","consent":true}`))); err == nil {
		t.Fatal("unsupported speech language accepted")
	}
}

func TestCoachTranslatesAnswerAndKeepsFigures(t *testing.T) {
	t.Setenv("SARVAM_API_KEY", "test-key")
	var got struct {
		Model    string
		Messages []struct{ Role, Content string }
	}
	reply := "सबसे ज़्यादा खर्च Groceries पर हुआ · ₹13,840.00."
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v2/chat/completions" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		got = struct {
			Model    string
			Messages []struct{ Role, Content string }
		}{}
		json.NewDecoder(r.Body).Decode(&got)
		json.NewEncoder(w).Encode(map[string]any{"choices": []map[string]any{{"message": map[string]string{"content": reply}}}})
	}))
	old := apiBase
	apiBase = srv.URL
	defer func() { apiBase = old }()
	in := `{"text":"Most spending went to Groceries · ₹13,840.00.","lang":"hi","consent":true}`
	b, err := coach(httptest.NewRequest("POST", "/api/coach/translate", strings.NewReader(in)))
	if err != nil || b.Transcript != reply {
		t.Fatal(err, b.Transcript)
	}
	if got.Model != "sarvam-105b" || len(got.Messages) != 2 || !strings.Contains(got.Messages[0].Content, "Hindi") || got.Messages[1].Content != "Most spending went to Groceries · ₹13,840.00." {
		t.Fatalf("unexpected translation payload: %+v", got)
	}
	// A translation that changes or drops a rupee figure must be refused.
	reply = "सबसे ज़्यादा खर्च Groceries पर हुआ · ₹13,000.00."
	if _, err := coach(httptest.NewRequest("POST", "/api/coach/translate", strings.NewReader(in))); err == nil {
		t.Fatal("translation with changed rupee figure accepted")
	}
	for _, bad := range []string{
		`{"text":"Net spending was ₹10.","lang":"hi"}`,
		`{"text":"Net spending was ₹10.","lang":"ta","consent":true}`,
		`{"text":"Net spending was ₹10.","lang":"en","consent":true}`,
	} {
		if _, err := coach(httptest.NewRequest("POST", "/api/coach/translate", strings.NewReader(bad))); err == nil {
			t.Fatalf("unsupported translation request accepted: %s", bad)
		}
	}
}
