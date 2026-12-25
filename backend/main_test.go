package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// syntheticWAV builds a minimal valid 16kHz mono 16-bit PCM WAV byte slice.
func syntheticWAV(samples int) []byte {
	var buf bytes.Buffer
	dataLen := uint32(samples * 2)
	buf.WriteString("RIFF")
	binary.Write(&buf, binary.LittleEndian, uint32(36+dataLen))
	buf.WriteString("WAVEfmt ")
	binary.Write(&buf, binary.LittleEndian, uint32(16))
	binary.Write(&buf, binary.LittleEndian, uint16(1))
	binary.Write(&buf, binary.LittleEndian, uint16(1))
	binary.Write(&buf, binary.LittleEndian, uint32(16000))
	binary.Write(&buf, binary.LittleEndian, uint32(32000))
	binary.Write(&buf, binary.LittleEndian, uint16(2))
	binary.Write(&buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	binary.Write(&buf, binary.LittleEndian, dataLen)
	buf.Write(make([]byte, dataLen))
	return buf.Bytes()
}

func TestBank(t *testing.T) {
	for _, tc := range []struct {
		name     string
		csv      string
		wantLen  int
		wantP    int64
		wantSkip int
		wantWarn bool
	}{
		{
			name:     "HDFC_with_preamble",
			csv:      "HDFC Bank Statement\nAccount: XXXX1234\n\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n24/12/26,UPI-TEA STALL,12345,24/12/26,\"1,020.50\",,6000.00\n24/12/26,Refund,,24/12/26,,100.00,6100.00\n,,Total,,,,",
			wantLen:  1,
			wantP:    102050,
			wantSkip: 2,
		},
		{
			name:     "SBI_debit_credit",
			csv:      "Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance\n25-Dec-2026,25-Dec-2026,ATM Cash,001,500.00,,4500.00\n25-Dec-2026,25-Dec-2026,Interest,002,,25.00,4525.00",
			wantLen:  1,
			wantP:    50000,
			wantSkip: 1,
		},
		{
			name:     "ICICI_inr_headers",
			csv:      "S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )\n1,24/12/2026,24/12/2026,-,Metro Card,Rs. 65.50,,5000\n2,25/12/2026,25/12/2026,-,Cashback,,INR 10.00,5010",
			wantLen:  1,
			wantP:    6550,
			wantSkip: 1,
		},
		{
			name:     "Axis_DR_CR_columns",
			csv:      "Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL\n24-12-2026,,GROCERY MART,340.00,,1200.00,001\n25-12-2026,,SALARY,,50000.00,51200.00,001",
			wantLen:  1,
			wantP:    34000,
			wantSkip: 1,
		},
		{
			name:     "Kotak_amount_type",
			csv:      "Transaction Date,Description,Amount,Dr / Cr\n24-12-2026,Tea,20.50,DR\n24-12-2026,Refund,10,CR",
			wantLen:  1,
			wantP:    2050,
			wantSkip: 1,
		},
		{
			name:     "Inline_DR_CR_in_amount",
			csv:      "Date,Particulars,Amount\n2026-12-24,Coffee,45.00 DR\n2026-12-24,Cashback,15.00 CR",
			wantLen:  1,
			wantP:    4500,
			wantSkip: 1,
		},
		{
			name:     "Signed_amount",
			csv:      "Date,Item,Amount\n2026-12-24,Tea,-20.50\n2026-12-24,Refund,10",
			wantLen:  1,
			wantP:    2050,
			wantSkip: 1,
		},
		{
			name:     "Untyped_positive_warns",
			csv:      "Date,Item,Amount\n2026-12-24,Tea,20.50",
			wantLen:  1,
			wantP:    2050,
			wantSkip: 0,
			wantWarn: true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(tc.csv)))
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if len(b.Expenses) != tc.wantLen || b.Expenses[0].Paise != tc.wantP || b.Skipped != tc.wantSkip {
				t.Fatalf("got %+v, want len=%d paise=%d skip=%d", b, tc.wantLen, tc.wantP, tc.wantSkip)
			}
			if tc.wantWarn && len(b.Warnings) == 0 {
				t.Fatalf("expected warning for untyped positive amounts, got none")
			}
			if !tc.wantWarn && len(b.Warnings) > 0 {
				t.Fatalf("unexpected warnings: %v", b.Warnings)
			}
		})
	}
}

func TestBankAmbiguousAndSkippedReasons(t *testing.T) {
	csvData := strings.Join([]string{
		"Date,Description,Debit,Credit",
		"24/12/2026,Valid Chai,20.00,",
		"24/12/2026,Both Populated,50.00,50.00",
		"24/12/2026,Credit Only,,100.00",
		"bad-date,Bad Date,10.00,",
		"24/12/2026,,10.00,",
		"24/12/2026,Zero Debit,0,",
	}, "\n")
	b, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(csvData)))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(b.Expenses) != 1 || b.Skipped != 5 || len(b.SkippedRows) != 5 {
		t.Fatalf("got len=%d skipped=%d details=%+v", len(b.Expenses), b.Skipped, b.SkippedRows)
	}
	wantReasons := []string{
		"ambiguous row: both debit and credit populated",
		"credit/deposit entry",
		"missing or invalid date",
		"missing description",
		"zero or missing debit amount",
	}
	for i, want := range wantReasons {
		if b.SkippedRows[i].Reason != want {
			t.Errorf("row %d reason = %q, want %q", i, b.SkippedRows[i].Reason, want)
		}
	}

	// Ambiguous Type column values
	typedCSV := strings.Join([]string{
		"Date,Description,Amount,Type",
		"2026-12-24,Bus,30.00,DR",
		"2026-12-24,Blank Type,40.00,",
		"2026-12-24,Transfer,50.00,TRANSFER",
	}, "\n")
	b2, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(typedCSV)))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(b2.Expenses) != 1 || b2.Skipped != 2 {
		t.Fatalf("got %+v", b2)
	}
	if b2.SkippedRows[0].Reason != "ambiguous or missing debit/credit type" {
		t.Errorf("got %q", b2.SkippedRows[0].Reason)
	}
	if !strings.Contains(b2.SkippedRows[1].Reason, "unrecognized transaction type") {
		t.Errorf("got %q", b2.SkippedRows[1].Reason)
	}
}

func TestVoice(t *testing.T) {
	t.Setenv("SARVAM_API_KEY", "test")
	wavBytes := syntheticWAV(160) // 44 + 320 bytes
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("api-subscription-key") != "test" {
			t.Error("key")
		}
		if r.URL.Path == "/speech-to-text" {
			if r.FormValue("model") != "saaras:v4" || r.FormValue("mode") != "codemix" {
				t.Error("model/mode")
			}
			f, _, err := r.FormFile("file")
			if err != nil {
				t.Error(err)
				return
			}
			defer f.Close()
			data, _ := io.ReadAll(f)
			if !bytes.HasPrefix(data, []byte("RIFF")) || len(data) != len(wavBytes) {
				t.Errorf("audio header/len mismatch: %d", len(data))
			}
			fmt.Fprint(w, `{"transcript":"Chai 20"}`)
			return
		}
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"expenses\":[{\"item\":\"Chai\",\"category\":\"Food\",\"amount\":20,\"date\":\"2026-12-25\"}]}"}}]}`)
	}))
	defer srv.Close()
	old := apiBase
	apiBase = srv.URL
	defer func() { apiBase = old }()

	b, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
	if err != nil || b.Transcript != "Chai 20" || len(b.Expenses) != 1 || b.Expenses[0].Paise != 2000 {
		t.Fatal(b, err)
	}
}

func TestVoiceFailures(t *testing.T) {
	wavBytes := syntheticWAV(80)

	t.Run("too_short_recording", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		_, err := voice(httptest.NewRequest("POST", "/", strings.NewReader("RIFFshort")))
		if err == nil || !strings.Contains(err.Error(), "invalid or oversized recording") {
			t.Fatalf("got %v", err)
		}
	})

	t.Run("missing_api_key", func(t *testing.T) {
		t.Chdir(t.TempDir())
		t.Setenv("SARVAM_API_KEY", "")
		_, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "SARVAM_API_KEY") {
			t.Fatalf("got %v", err)
		}
	})

	t.Run("stt_http_error", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "rate limit", http.StatusTooManyRequests)
		}))
		defer srv.Close()
		old := apiBase
		apiBase = srv.URL
		defer func() { apiBase = old }()

		_, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "HTTP 429") {
			t.Fatalf("got %v", err)
		}
	})

	t.Run("stt_invalid_json", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, `{not-json`)
		}))
		defer srv.Close()
		old := apiBase
		apiBase = srv.URL
		defer func() { apiBase = old }()

		_, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "invalid Sarvam response") {
			t.Fatalf("got %v", err)
		}
	})

	t.Run("stt_empty_transcript", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, `{"transcript":"   "}`)
		}))
		defer srv.Close()
		old := apiBase
		apiBase = srv.URL
		defer func() { apiBase = old }()

		_, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "enter a short expense description") {
			t.Fatalf("got %v", err)
		}
	})

	t.Run("chat_http_error_preserves_transcript", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/speech-to-text" {
				fmt.Fprint(w, `{"transcript":"Auto 40"}`)
				return
			}
			http.Error(w, "upstream error", http.StatusBadGateway)
		}))
		defer srv.Close()
		old := apiBase
		apiBase = srv.URL
		defer func() { apiBase = old }()

		b, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "HTTP 502") || b.Transcript != "Auto 40" {
			t.Fatalf("got batch=%+v err=%v", b, err)
		}
	})

	t.Run("chat_unusable_extraction", func(t *testing.T) {
		t.Setenv("SARVAM_API_KEY", "test")
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/speech-to-text" {
				fmt.Fprint(w, `{"transcript":"Hello world"}`)
				return
			}
			fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"expenses\":[]}"}}]}`)
		}))
		defer srv.Close()
		old := apiBase
		apiBase = srv.URL
		defer func() { apiBase = old }()

		b, err := voice(httptest.NewRequest("POST", "/", bytes.NewReader(wavBytes)))
		if err == nil || !strings.Contains(err.Error(), "no usable expenses found") || b.Transcript != "Hello world" {
			t.Fatalf("got batch=%+v err=%v", b, err)
		}
	})
}
