package main

import (
	"os"
	"testing"
)

// Tests use their own temporary working directories, even when launched
// from a shell configured to run a server against an external ledger.
func TestMain(m *testing.M) {
	if err := os.Unsetenv("UNDIYAL_LEDGER"); err != nil {
		panic(err)
	}
	os.Exit(m.Run())
}
