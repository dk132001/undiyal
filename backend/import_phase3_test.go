package main

import (
	"archive/zip"
	"bytes"
	"net/http/httptest"
	"strings"
	"testing"
)

func buildSyntheticXLSX(t *testing.T, includeMacro bool) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name, content string) {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	add("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Transactions" sheetId="1" r:id="rId1"/>
    <sheet name="SecretNotes" sheetId="2" state="hidden" r:id="rId2"/>
  </sheets>
</workbook>`)
	add("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`)
	add("xl/sharedStrings.xml", `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>Date</t></si>
  <si><t>Description</t></si>
  <si><t>Debit</t></si>
  <si><t>Credit</t></si>
  <si><t>Tea</t></si>
  <si><t>Refund</t></si>
</sst>`)
	add("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>25/12/2026</t></is></c><c r="B2" t="s"><v>4</v></c><c r="C2"><f>10+10</f><v>20.00</v></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>25/12/2026</t></is></c><c r="B3" t="s"><v>5</v></c><c r="D3"><v>5.00</v></c></row>
  </sheetData>
</worksheet>`)
	add("xl/worksheets/sheet2.xml", `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`)
	if includeMacro {
		add("xl/vbaProject.bin", "dummy-macro-bytes")
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestPhase3DateOrderAndBalanceCheck(t *testing.T) {
	csvData := "Date,Description,Debit,Credit\n03/04/2026,Tea,20.00,\n03/04/2026,Salary,,100.00\n"
	bDMY, err := statement(httptest.NewRequest("POST", "/?dateOrder=DMY&openingPaise=10000&closingPaise=18000", strings.NewReader(csvData)))
	if err != nil {
		t.Fatal(err)
	}
	if !bDMY.AmbiguousDates || bDMY.Expenses[0].Date != "2026-04-03" {
		t.Fatalf("expected DMY 2026-04-03 and AmbiguousDates=true, got %+v", bDMY)
	}
	if bDMY.BalanceCheck == nil || bDMY.BalanceCheck.Status != "verified" || bDMY.BalanceCheck.ComputedClosingPaise != 18000 {
		t.Fatalf("expected verified balance check, got %+v", bDMY.BalanceCheck)
	}

	bMDY, err := statement(httptest.NewRequest("POST", "/?dateOrder=MDY&openingPaise=10000&closingPaise=19000", strings.NewReader(csvData)))
	if err != nil {
		t.Fatal(err)
	}
	if bMDY.Expenses[0].Date != "2026-03-04" {
		t.Fatalf("expected MDY 2026-03-04, got %s", bMDY.Expenses[0].Date)
	}
	if bMDY.BalanceCheck == nil || bMDY.BalanceCheck.Status != "mismatch" || bMDY.BalanceCheck.DifferencePaise != -1000 {
		t.Fatalf("expected mismatch -1000, got %+v", bMDY.BalanceCheck)
	}

	bMissing, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(csvData)))
	if err != nil {
		t.Fatal(err)
	}
	if bMissing.BalanceCheck == nil || bMissing.BalanceCheck.Status != "missing" {
		t.Fatalf("expected missing balance check, got %+v", bMissing.BalanceCheck)
	}
}

func TestPhase3DerivedOpeningBalanceFromRunningBalance(t *testing.T) {
	csvData := "Date,Narration,Withdrawal Amt.,Deposit Amt.,Balance\n" +
		"01/11/2026,Salary,,45000.00,95000.00\n" +
		"02/11/2026,Loan,8500.00,,86500.00\n" +
		"03/11/2026,Refund,,300.00,86800.00\n"
	b, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(csvData)))
	if err != nil {
		t.Fatal(err)
	}
	if b.BalanceCheck == nil || b.BalanceCheck.Status != "verified" {
		t.Fatalf("expected derived balance check verified, got %+v", b.BalanceCheck)
	}
	if b.BalanceCheck.OpeningPaise != 5000000 || b.BalanceCheck.ClosingPaise != 8680000 {
		t.Fatalf("unexpected derived balances: %+v", b.BalanceCheck)
	}
	if len(b.Credits) != 2 {
		t.Fatalf("expected 2 credits (salary and refund), got %d", len(b.Credits))
	}

	tampered := strings.Replace(csvData, "86800.00", "86850.00", 1)
	bad, err := statement(httptest.NewRequest("POST", "/", strings.NewReader(tampered)))
	if err != nil {
		t.Fatal(err)
	}
	if bad.BalanceCheck == nil || bad.BalanceCheck.Status != "mismatch" || bad.BalanceCheck.DifferencePaise != -5000 {
		t.Fatalf("expected mismatch of -5000 paise, got %+v", bad.BalanceCheck)
	}
}

func TestPhase3XLSXAndXLS(t *testing.T) {
	xlsxBytes := buildSyntheticXLSX(t, true)
	b, err := parseXLSX(xlsxBytes, "", ImportOptions{AccountID: "acct_a"})
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Expenses) != 1 || b.Expenses[0].Paise != 2000 || len(b.Credits) != 1 || b.Credits[0].Paise != 500 {
		t.Fatalf("unexpected xlsx parse: %+v", b)
	}
	if len(b.HiddenSheets) != 1 || b.HiddenSheets[0] != "SecretNotes" || b.SelectedSheet != "Transactions" {
		t.Fatalf("expected hidden sheet warning, got %+v", b)
	}
	if len(b.Warnings) < 2 {
		t.Fatalf("expected hidden sheet + macro warnings, got %v", b.Warnings)
	}

	htmlXLS := "<html><table><tr><th>Date</th><th>Narration</th><th>Debit</th></tr><tr><td>25/12/2026</td><td>Metro</td><td>65.50</td></tr></table></html>"
	bXLS, err := parseXLS([]byte(htmlXLS), ImportOptions{})
	if err != nil || len(bXLS.Expenses) != 1 || bXLS.Expenses[0].Paise != 6550 {
		t.Fatalf("html xls failed: %+v err=%v", bXLS, err)
	}

	if _, err := parseXLS([]byte{0xD0, 0xCF, 0x11, 0xE0, 0, 0, 0, 0}, ImportOptions{}); err == nil {
		t.Fatal("expected binary BIFF8 .xls rejection")
	}
}
