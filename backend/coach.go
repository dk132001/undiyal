package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
)

type SavingsGoal struct {
	Name   string `json:"name"`
	Target int64  `json:"target"`
	Saved  int64  `json:"saved"`
}

func savingsGoal(r *http.Request) (Batch, error) {
	lock.Lock()
	defer lock.Unlock()
	b, err := load()
	if err != nil {
		return Batch{}, err
	}
	if r.Method == "POST" {
		var in struct {
			Scope string
			Goal  SavingsGoal
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil {
			return Batch{}, errors.New("Invalid goal")
		}
		valid := in.Scope == "all"
		for _, a := range b.Accounts {
			if a.ID == in.Scope {
				valid = true
			}
		}
		g := in.Goal
		g.Name = strings.TrimSpace(g.Name)
		if !valid || g.Name == "" || len(g.Name) > 240 || g.Target <= 0 || g.Target > 100000000000 || g.Saved < 0 || g.Saved > 100000000000 {
			return Batch{}, errors.New("Check the goal, target and saved amounts")
		}
		if b.Goals == nil {
			b.Goals = map[string]SavingsGoal{}
		}
		b.Goals[in.Scope] = g
		if err = writeLedger(&b); err != nil {
			return Batch{}, err
		}
	}
	return Batch{Goals: b.Goals}, nil
}

// The model only selects a supported question. Monetary figures are computed locally.
func coach(r *http.Request) (Batch, error) {
	var in struct {
		Text, Lang string
		Consent    bool
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || !in.Consent || strings.TrimSpace(in.Text) == "" || len(in.Text) > 1800 {
		return Batch{}, errors.New("Enter a short question and allow Sarvam processing")
	}
	speech := r.URL.Path == "/api/coach/speak"
	path := "/v2/chat/completions"
	payload := map[string]any{"model": "sarvam-105b", "messages": []map[string]string{
		{"role": "system", "content": "Classify this Tamil or English personal spending question. Only output JSON with intent one of total, largest, saving, goal, trend, recurring (repeated bills), alerts (unusual spending), category, unknown; period selected or previous (last month); category one of Food, Dining, Groceries, Travel, Shopping, Fuel, Bills, Entertainment, Rent, Health, Education or empty. For food including dining use Food. For unsupported questions use unknown. Never give advice or amounts."},
		{"role": "user", "content": in.Text}}}
	if speech {
		lang := "en-IN"
		if in.Lang == "ta" {
			lang = "ta-IN"
		}
		path = "/text-to-speech"
		payload = map[string]any{"text": in.Text, "target_language_code": lang, "model": "bulbul:v3", "speaker": "priya", "speech_sample_rate": 16000}
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(r.Context(), "POST", apiBase+path, bytes.NewReader(body))
	if err != nil {
		return Batch{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	var res struct {
		Audios  []string
		Choices []struct{ Message struct{ Content string } }
	}
	if err = call(req, &res); err != nil {
		return Batch{}, err
	}
	if speech && len(res.Audios) > 0 {
		return Batch{Transcript: res.Audios[0]}, nil
	}
	if !speech && len(res.Choices) > 0 {
		s := res.Choices[0].Message.Content
		i, j := strings.Index(s, "{"), strings.LastIndex(s, "}")
		if i >= 0 && j > i && json.Valid([]byte(s[i:j+1])) {
			return Batch{Transcript: s[i : j+1]}, nil
		}
	}
	return Batch{}, errors.New("Please try a shorter question or answer")
}
