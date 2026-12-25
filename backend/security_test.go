package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPhase7LockChangeRecoverAndBackupRestore(t *testing.T) {
	t.Chdir(t.TempDir())
	activeDEK = nil
	defer func() { activeDEK = nil }()

	// Seed one transaction before enabling lock
	if _, err := save(httptest.NewRequest("POST", "/", strings.NewReader(`{"expenses":[{"item":"Chai","category":"Food","date":"2026-12-25","paise":2000}]}`))); err != nil {
		t.Fatal(err)
	}

	// Enable lock
	req := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"secret123"}`))
	req.Header.Set("X-PaisaBol", "1")
	rec := httptest.NewRecorder()
	enableLockHandler(rec, req)
	if rec.Code != 200 {
		t.Fatalf("enableLock failed: %d %s", rec.Code, rec.Body.String())
	}
	var enableRes struct {
		RecoveryKey string `json:"recoveryKey"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &enableRes); err != nil || enableRes.RecoveryKey == "" {
		t.Fatalf("missing recovery key: %s", rec.Body.String())
	}

	// Lock now
	reqLock := httptest.NewRequest("POST", "/", nil)
	reqLock.Header.Set("X-PaisaBol", "1")
	recLock := httptest.NewRecorder()
	lockNowHandler(recLock, reqLock)
	if !isLedgerLocked() {
		t.Fatal("expected ledger to be locked")
	}

	// Loading while locked must fail
	if _, err := load(); err == nil {
		t.Fatal("expected load() error while locked")
	}

	// Wrong passphrase must fail
	reqBad := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"wrongpass"}`))
	reqBad.Header.Set("X-PaisaBol", "1")
	recBad := httptest.NewRecorder()
	unlockHandler(recBad, reqBad)
	if recBad.Code == 200 || !isLedgerLocked() {
		t.Fatal("expected unlock failure on wrong passphrase")
	}

	// Correct passphrase unlocks
	reqOK := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"secret123"}`))
	reqOK.Header.Set("X-PaisaBol", "1")
	recOK := httptest.NewRecorder()
	unlockHandler(recOK, reqOK)
	if recOK.Code != 200 || isLedgerLocked() {
		t.Fatalf("unlock failed: %d %s", recOK.Code, recOK.Body.String())
	}

	// Change passphrase
	reqChg := httptest.NewRequest("POST", "/", strings.NewReader(`{"currentPassphrase":"secret123","newPassphrase":"newsecret456"}`))
	reqChg.Header.Set("X-PaisaBol", "1")
	recChg := httptest.NewRecorder()
	changePassphraseHandler(recChg, reqChg)
	if recChg.Code != 200 {
		t.Fatalf("change passphrase failed: %d %s", recChg.Code, recChg.Body.String())
	}

	// Recover with recovery key
	reqRec := httptest.NewRequest("POST", "/", strings.NewReader(`{"recoveryKey":"`+enableRes.RecoveryKey+`","newPassphrase":"recovered789"}`))
	reqRec.Header.Set("X-PaisaBol", "1")
	recRec := httptest.NewRecorder()
	recoverLockHandler(recRec, reqRec)
	if recRec.Code != 200 {
		t.Fatalf("recover failed: %d %s", recRec.Code, recRec.Body.String())
	}

	// Export encrypted backup
	reqExp := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"backuppass1"}`))
	reqExp.Header.Set("X-PaisaBol", "1")
	recExp := httptest.NewRecorder()
	exportBackupHandler(recExp, reqExp)
	if recExp.Code != 200 {
		t.Fatalf("export backup failed: %d %s", recExp.Code, recExp.Body.String())
	}
	backupJSON := recExp.Body.String()

	// Wrong passphrase on restore must fail
	reqWrongRes := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"wrong","backup":`+backupJSON+`}`))
	reqWrongRes.Header.Set("X-PaisaBol", "1")
	recWrongRes := httptest.NewRecorder()
	restoreBackupHandler(recWrongRes, reqWrongRes)
	if recWrongRes.Code == 200 {
		t.Fatal("expected restore failure on wrong passphrase")
	}

	// Damaged backup must fail
	var env encryptedEnvelope
	_ = json.Unmarshal([]byte(backupJSON), &env)
	env.Ciphertext = "AAAA" + env.Ciphertext[4:]
	damagedBytes, _ := json.Marshal(env)
	reqDmg := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"backuppass1","backup":`+string(damagedBytes)+`}`))
	reqDmg.Header.Set("X-PaisaBol", "1")
	recDmg := httptest.NewRecorder()
	restoreBackupHandler(recDmg, reqDmg)
	if recDmg.Code == 200 {
		t.Fatal("expected restore failure on damaged backup")
	}

	// Valid restore round trip
	reqGoodRes := httptest.NewRequest("POST", "/", strings.NewReader(`{"passphrase":"backuppass1","backup":`+backupJSON+`}`))
	reqGoodRes.Header.Set("X-PaisaBol", "1")
	recGoodRes := httptest.NewRecorder()
	restoreBackupHandler(recGoodRes, reqGoodRes)
	if recGoodRes.Code != 200 {
		t.Fatalf("valid restore failed: %d %s", recGoodRes.Code, recGoodRes.Body.String())
	}
	loaded, err := load()
	if err != nil || len(loaded.Expenses) != 1 || loaded.Expenses[0].Item != "Chai" {
		t.Fatalf("restored ledger mismatch: %+v err=%v", loaded, err)
	}
}
