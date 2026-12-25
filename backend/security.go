package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const (
	pbkdf2Iterations = 210000
	backupFormat     = "undiyal-backup-v1"
)

type securityMeta struct {
	Enabled         bool   `json:"enabled"`
	PassSalt        string `json:"passSalt"`
	PassNonce       string `json:"passNonce"`
	WrappedDEKPass  string `json:"wrappedDekPass"`
	RecSalt         string `json:"recSalt"`
	RecNonce        string `json:"recNonce"`
	WrappedDEKRec   string `json:"wrappedDekRec"`
}

type encryptedEnvelope struct {
	Format     string `json:"format"`
	KDF        string `json:"kdf"`
	Iterations int    `json:"iterations"`
	Salt       string `json:"salt"`
	Nonce      string `json:"nonce"`
	Ciphertext string `json:"ciphertext"`
}

var activeDEK []byte

func secMetaPath() string {
	return ledgerPath() + ".sec"
}

func loadSecMeta() (securityMeta, bool, error) {
	data, err := os.ReadFile(secMetaPath())
	if errors.Is(err, os.ErrNotExist) {
		return securityMeta{}, false, nil
	}
	if err != nil {
		return securityMeta{}, false, err
	}
	var m securityMeta
	if err := json.Unmarshal(data, &m); err != nil {
		return securityMeta{}, false, err
	}
	return m, m.Enabled, nil
}

func writeSecMeta(m securityMeta) error {
	data, err := json.Marshal(m)
	if err != nil {
		return err
	}
	p := secMetaPath()
	if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, data, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

func deriveKey(secret string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, secret, salt, pbkdf2Iterations, 32)
}

func randBytes(n int) ([]byte, error) {
	b := make([]byte, n)
	if _, err := io.ReadFull(rand.Reader, b); err != nil {
		return nil, err
	}
	return b, nil
}

func sealAESGCM(key, plaintext, aad []byte) (nonce, ct []byte, err error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, err
	}
	nonce, err = randBytes(gcm.NonceSize())
	if err != nil {
		return nil, nil, err
	}
	ct = gcm.Seal(nil, nonce, plaintext, aad)
	return nonce, ct, nil
}

func openAESGCM(key, nonce, ct, aad []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return gcm.Open(nil, nonce, ct, aad)
}

func isLedgerLocked() bool {
	_, enabled, err := loadSecMeta()
	if err != nil || !enabled {
		return false
	}
	return len(activeDEK) != 32
}

func securityStatusHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	_, enabled, _ := loadSecMeta()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"lockEnabled": enabled,
		"locked":      enabled && len(activeDEK) != 32,
	})
}

func enableLockHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	var in struct {
		Passphrase string `json:"passphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.Passphrase) < 6 {
		http.Error(w, "passphrase must be at least 6 characters", 422)
		return
	}
	if _, enabled, _ := loadSecMeta(); enabled {
		http.Error(w, "lock is already enabled", 422)
		return
	}
	b, err := load()
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	dek, err := randBytes(32)
	if err != nil {
		http.Error(w, "key generation failed", 500)
		return
	}
	recBytes, err := randBytes(12)
	if err != nil {
		http.Error(w, "recovery key generation failed", 500)
		return
	}
	recoveryKey := strings.ToUpper(hex.EncodeToString(recBytes))

	passSalt, _ := randBytes(16)
	recSalt, _ := randBytes(16)
	passKEK, err := deriveKey(in.Passphrase, passSalt)
	if err != nil {
		http.Error(w, "key derivation failed", 500)
		return
	}
	recKEK, err := deriveKey(recoveryKey, recSalt)
	if err != nil {
		http.Error(w, "key derivation failed", 500)
		return
	}
	pNonce, pCT, err := sealAESGCM(passKEK, dek, []byte("dek-pass"))
	if err != nil {
		http.Error(w, "wrap failed", 500)
		return
	}
	rNonce, rCT, err := sealAESGCM(recKEK, dek, []byte("dek-rec"))
	if err != nil {
		http.Error(w, "wrap failed", 500)
		return
	}
	meta := securityMeta{
		Enabled:        true,
		PassSalt:       base64.StdEncoding.EncodeToString(passSalt),
		PassNonce:      base64.StdEncoding.EncodeToString(pNonce),
		WrappedDEKPass: base64.StdEncoding.EncodeToString(pCT),
		RecSalt:        base64.StdEncoding.EncodeToString(recSalt),
		RecNonce:       base64.StdEncoding.EncodeToString(rNonce),
		WrappedDEKRec:  base64.StdEncoding.EncodeToString(rCT),
	}
	activeDEK = dek
	if err := writeSecMeta(meta); err != nil {
		activeDEK = nil
		http.Error(w, err.Error(), 500)
		return
	}
	if err := writeLedger(&b); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"lockEnabled": true,
		"locked":      false,
		"recoveryKey": recoveryKey,
	})
}

func unlockHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	var in struct {
		Passphrase string `json:"passphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Passphrase == "" {
		http.Error(w, "enter passphrase", 422)
		return
	}
	meta, enabled, err := loadSecMeta()
	if err != nil || !enabled {
		http.Error(w, "lock is not enabled", 422)
		return
	}
	salt, _ := base64.StdEncoding.DecodeString(meta.PassSalt)
	nonce, _ := base64.StdEncoding.DecodeString(meta.PassNonce)
	ct, _ := base64.StdEncoding.DecodeString(meta.WrappedDEKPass)
	kek, err := deriveKey(in.Passphrase, salt)
	if err != nil {
		http.Error(w, "unlock failed", 422)
		return
	}
	dek, err := openAESGCM(kek, nonce, ct, []byte("dek-pass"))
	if err != nil {
		http.Error(w, "incorrect passphrase", 422)
		return
	}
	activeDEK = dek
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"lockEnabled": true, "locked": false})
}

func lockNowHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	activeDEK = nil
	_, enabled, _ := loadSecMeta()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"lockEnabled": enabled, "locked": enabled})
}

func changePassphraseHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	var in struct {
		CurrentPassphrase string `json:"currentPassphrase"`
		NewPassphrase     string `json:"newPassphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.NewPassphrase) < 6 {
		http.Error(w, "new passphrase must be at least 6 characters", 422)
		return
	}
	meta, enabled, err := loadSecMeta()
	if err != nil || !enabled {
		http.Error(w, "lock is not enabled", 422)
		return
	}
	salt, _ := base64.StdEncoding.DecodeString(meta.PassSalt)
	nonce, _ := base64.StdEncoding.DecodeString(meta.PassNonce)
	ct, _ := base64.StdEncoding.DecodeString(meta.WrappedDEKPass)
	oldKEK, err := deriveKey(in.CurrentPassphrase, salt)
	if err != nil {
		http.Error(w, "incorrect current passphrase", 422)
		return
	}
	dek, err := openAESGCM(oldKEK, nonce, ct, []byte("dek-pass"))
	if err != nil {
		http.Error(w, "incorrect current passphrase", 422)
		return
	}
	newSalt, _ := randBytes(16)
	newKEK, err := deriveKey(in.NewPassphrase, newSalt)
	if err != nil {
		http.Error(w, "key derivation failed", 500)
		return
	}
	newNonce, newCT, err := sealAESGCM(newKEK, dek, []byte("dek-pass"))
	if err != nil {
		http.Error(w, "wrap failed", 500)
		return
	}
	meta.PassSalt = base64.StdEncoding.EncodeToString(newSalt)
	meta.PassNonce = base64.StdEncoding.EncodeToString(newNonce)
	meta.WrappedDEKPass = base64.StdEncoding.EncodeToString(newCT)
	if err := writeSecMeta(meta); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	activeDEK = dek
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true})
}

func recoverLockHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	var in struct {
		RecoveryKey   string `json:"recoveryKey"`
		NewPassphrase string `json:"newPassphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.NewPassphrase) < 6 {
		http.Error(w, "new passphrase must be at least 6 characters", 422)
		return
	}
	meta, enabled, err := loadSecMeta()
	if err != nil || !enabled {
		http.Error(w, "lock is not enabled", 422)
		return
	}
	rSalt, _ := base64.StdEncoding.DecodeString(meta.RecSalt)
	rNonce, _ := base64.StdEncoding.DecodeString(meta.RecNonce)
	rCT, _ := base64.StdEncoding.DecodeString(meta.WrappedDEKRec)
	recKEK, err := deriveKey(strings.ToUpper(strings.TrimSpace(in.RecoveryKey)), rSalt)
	if err != nil {
		http.Error(w, "invalid recovery key", 422)
		return
	}
	dek, err := openAESGCM(recKEK, rNonce, rCT, []byte("dek-rec"))
	if err != nil {
		http.Error(w, "invalid recovery key", 422)
		return
	}
	newSalt, _ := randBytes(16)
	newKEK, _ := deriveKey(in.NewPassphrase, newSalt)
	newNonce, newCT, err := sealAESGCM(newKEK, dek, []byte("dek-pass"))
	if err != nil {
		http.Error(w, "wrap failed", 500)
		return
	}
	meta.PassSalt = base64.StdEncoding.EncodeToString(newSalt)
	meta.PassNonce = base64.StdEncoding.EncodeToString(newNonce)
	meta.WrappedDEKPass = base64.StdEncoding.EncodeToString(newCT)
	if err := writeSecMeta(meta); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	activeDEK = dek
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"lockEnabled": true, "locked": false})
}

func exportBackupHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	if isLedgerLocked() {
		http.Error(w, "unlock ledger first", 423)
		return
	}
	var in struct {
		Passphrase string `json:"passphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.Passphrase) < 6 {
		http.Error(w, "backup passphrase must be at least 6 characters", 422)
		return
	}
	b, err := load()
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	plain, err := json.Marshal(b)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	salt, _ := randBytes(16)
	key, err := deriveKey(in.Passphrase, salt)
	if err != nil {
		http.Error(w, "key derivation failed", 500)
		return
	}
	nonce, ct, err := sealAESGCM(key, plain, []byte(backupFormat))
	if err != nil {
		http.Error(w, "encryption failed", 500)
		return
	}
	env := encryptedEnvelope{
		Format:     backupFormat,
		KDF:        "pbkdf2-sha256",
		Iterations: pbkdf2Iterations,
		Salt:       base64.StdEncoding.EncodeToString(salt),
		Nonce:      base64.StdEncoding.EncodeToString(nonce),
		Ciphertext: base64.StdEncoding.EncodeToString(ct),
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(env)
}

func restoreBackupHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	lock.Lock()
	defer lock.Unlock()
	if isLedgerLocked() {
		http.Error(w, "unlock ledger first", 423)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
	var in struct {
		Passphrase string            `json:"passphrase"`
		Backup     encryptedEnvelope `json:"backup"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid restore request", 422)
		return
	}
	if in.Backup.Format != backupFormat {
		http.Error(w, "unsupported backup format (expected undiyal-backup-v1)", 422)
		return
	}
	salt, err1 := base64.StdEncoding.DecodeString(in.Backup.Salt)
	nonce, err2 := base64.StdEncoding.DecodeString(in.Backup.Nonce)
	ct, err3 := base64.StdEncoding.DecodeString(in.Backup.Ciphertext)
	if err1 != nil || err2 != nil || err3 != nil || len(salt) == 0 || len(nonce) == 0 || len(ct) == 0 {
		http.Error(w, "damaged backup envelope", 422)
		return
	}
	key, err := deriveKey(in.Passphrase, salt)
	if err != nil {
		http.Error(w, "key derivation failed", 422)
		return
	}
	plain, err := openAESGCM(key, nonce, ct, []byte(backupFormat))
	if err != nil {
		http.Error(w, "wrong passphrase or damaged backup", 422)
		return
	}
	var restored Batch
	if err := json.Unmarshal(plain, &restored); err != nil {
		http.Error(w, "damaged backup payload", 422)
		return
	}
	normalizeLedger(&restored)
	for i := range restored.Expenses {
		if err := validateExpense(&restored.Expenses[i], restored.Accounts); err != nil {
			http.Error(w, "invalid transaction in backup: "+err.Error(), 422)
			return
		}
	}
	if err := writeLedger(&restored); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(restored)
}
