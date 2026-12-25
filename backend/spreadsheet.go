package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	maxSpreadsheetBytes = 5 << 20
	maxSpreadsheetRows  = 10000
	maxSpreadsheetCells = 50000
)

type xlsxWorkbook struct {
	Sheets []struct {
		Name    string `xml:"name,attr"`
		SheetID string `xml:"sheetId,attr"`
		State   string `xml:"state,attr"`
		RID     string `xml:"id,attr"`
	} `xml:"sheets>sheet"`
}

type xlsxRels struct {
	Rels []struct {
		ID     string `xml:"Id,attr"`
		Target string `xml:"Target,attr"`
	} `xml:"Relationship"`
}

type xlsxSST struct {
	SI []struct {
		T string `xml:"t"`
		R []struct {
			T string `xml:"t"`
		} `xml:"r"`
	} `xml:"si"`
}

type xlsxWorksheet struct {
	Rows []struct {
		R     int `xml:"r,attr"`
		Cells []struct {
			Ref string `xml:"r,attr"`
			T   string `xml:"t,attr"`
			V   string `xml:"v"`
			IS  struct {
				T string `xml:"t"`
			} `xml:"is"`
		} `xml:"c"`
	} `xml:"sheetData>row"`
}

func colIndexFromRef(ref string) int {
	col := 0
	for _, ch := range ref {
		if ch >= 'A' && ch <= 'Z' {
			col = col*26 + int(ch-'A'+1)
		} else if ch >= 'a' && ch <= 'z' {
			col = col*26 + int(ch-'a'+1)
		} else {
			break
		}
	}
	if col <= 0 {
		return 0
	}
	return col - 1
}

func readZipFileLimited(f *zip.File, limit int64) ([]byte, error) {
	rc, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	return io.ReadAll(io.LimitReader(rc, limit))
}

func parseXLSX(data []byte, sheetName string, opts ImportOptions) (Batch, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return Batch{}, errors.New("invalid or encrypted XLSX file")
	}
	files := map[string]*zip.File{}
	hasMacros := false
	for _, f := range zr.File {
		files[strings.TrimPrefix(f.Name, "/")] = f
		if strings.Contains(strings.ToLower(f.Name), "vbaproject.bin") {
			hasMacros = true
		}
	}
	wbFile, ok := files["xl/workbook.xml"]
	if !ok {
		return Batch{}, errors.New("missing xl/workbook.xml in XLSX")
	}
	wbBytes, err := readZipFileLimited(wbFile, 2<<20)
	if err != nil {
		return Batch{}, err
	}
	var wb xlsxWorkbook
	if err := xml.Unmarshal(wbBytes, &wb); err != nil || len(wb.Sheets) == 0 {
		return Batch{}, errors.New("could not read workbook sheets")
	}

	relTarget := map[string]string{}
	if relFile, ok := files["xl/_rels/workbook.xml.rels"]; ok {
		if rb, err := readZipFileLimited(relFile, 1<<20); err == nil {
			var rels xlsxRels
			if xml.Unmarshal(rb, &rels) == nil {
				for _, r := range rels.Rels {
					t := strings.TrimPrefix(r.Target, "/")
					if !strings.HasPrefix(t, "xl/") {
						t = "xl/" + t
					}
					relTarget[r.ID] = t
				}
			}
		}
	}

	var allSheets []string
	var hiddenSheets []string
	selected := sheetName
	selectedTarget := ""
	for i, s := range wb.Sheets {
		allSheets = append(allSheets, s.Name)
		if s.State == "hidden" || s.State == "veryHidden" {
			hiddenSheets = append(hiddenSheets, s.Name)
		}
		if selected == "" && s.State != "hidden" && s.State != "veryHidden" {
			selected = s.Name
		}
		if selected == s.Name {
			selectedTarget = relTarget[s.RID]
			if selectedTarget == "" {
				selectedTarget = "xl/worksheets/sheet" + strconv.Itoa(i+1) + ".xml"
			}
		}
	}
	if selected == "" && len(wb.Sheets) > 0 {
		selected = wb.Sheets[0].Name
		selectedTarget = "xl/worksheets/sheet1.xml"
	}

	var sst []string
	if sstFile, ok := files["xl/sharedStrings.xml"]; ok {
		if sb, err := readZipFileLimited(sstFile, 4<<20); err == nil {
			var s xlsxSST
			if xml.Unmarshal(sb, &s) == nil {
				for _, si := range s.SI {
					if si.T != "" {
						sst = append(sst, si.T)
					} else {
						var b strings.Builder
						for _, r := range si.R {
							b.WriteString(r.T)
						}
						sst = append(sst, b.String())
					}
				}
			}
		}
	}

	sheetFile, ok := files[selectedTarget]
	if !ok {
		return Batch{}, errors.New("selected worksheet not found")
	}
	shBytes, err := readZipFileLimited(sheetFile, 4<<20)
	if err != nil {
		return Batch{}, err
	}
	var ws xlsxWorksheet
	if err := xml.Unmarshal(shBytes, &ws); err != nil {
		return Batch{}, errors.New("could not parse worksheet XML")
	}
	if len(ws.Rows) > maxSpreadsheetRows {
		return Batch{}, errors.New("worksheet exceeds 10,000 row limit")
	}

	var rows [][]string
	cells := 0
	for _, r := range ws.Rows {
		maxCol := 0
		for _, c := range r.Cells {
			idx := colIndexFromRef(c.Ref)
			if idx > maxCol {
				maxCol = idx
			}
		}
		if maxCol > 100 {
			maxCol = 100
		}
		row := make([]string, maxCol+1)
		for _, c := range r.Cells {
			cells++
			if cells > maxSpreadsheetCells {
				return Batch{}, errors.New("worksheet exceeds 50,000 cell limit")
			}
			idx := colIndexFromRef(c.Ref)
			if idx >= len(row) {
				continue
			}
			val := c.V
			switch c.T {
			case "s":
				if si, err := strconv.Atoi(strings.TrimSpace(c.V)); err == nil && si >= 0 && si < len(sst) {
					val = sst[si]
				}
			case "inlineStr":
				val = c.IS.T
			}
			row[idx] = strings.TrimSpace(val)
		}
		rows = append(rows, row)
	}

	opts.Source = "xlsx"
	b, err := parseStatementRows(rows, opts)
	if err != nil {
		b.Sheets = allSheets
		b.SelectedSheet = selected
		b.HiddenSheets = hiddenSheets
		return b, err
	}
	b.Sheets = allSheets
	b.SelectedSheet = selected
	b.HiddenSheets = hiddenSheets
	if len(hiddenSheets) > 0 {
		b.Warnings = append(b.Warnings, "Hidden sheet(s) detected: "+strings.Join(hiddenSheets, ", ")+". Saved values only were read; formulas and macros are never executed.")
	}
	if hasMacros {
		b.Warnings = append(b.Warnings, "Macro project detected and ignored; only saved cell values were read.")
	}
	return b, nil
}

var htmlRowRe = regexp.MustCompile(`(?is)<tr[^>]*>(.*?)</tr>`)
var htmlCellRe = regexp.MustCompile(`(?is)<t[dh][^>]*>(.*?)</t[dh]>`)
var htmlTagRe = regexp.MustCompile(`(?s)<[^>]+>`)

func parseXLS(data []byte, opts ImportOptions) (Batch, error) {
	if len(data) >= 8 && data[0] == 0xD0 && data[1] == 0xCF && data[2] == 0x11 && data[3] == 0xE0 {
		return Batch{}, errors.New("binary .xls (BIFF8) is not supported directly; save as .xlsx or .csv")
	}
	text := string(data)
	lower := strings.ToLower(text)
	var rows [][]string
	if strings.Contains(lower, "<table") || strings.Contains(lower, "<tr") {
		for _, rm := range htmlRowRe.FindAllStringSubmatch(text, maxSpreadsheetRows) {
			var row []string
			for _, cm := range htmlCellRe.FindAllStringSubmatch(rm[1], 100) {
				cell := strings.TrimSpace(htmlTagRe.ReplaceAllString(cm[1], ""))
				cell = strings.NewReplacer("&amp;", "&", "&lt;", "<", "&gt;", ">", "&nbsp;", " ").Replace(cell)
				row = append(row, cell)
			}
			if len(row) > 0 {
				rows = append(rows, row)
			}
		}
	} else {
		for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
			if len(rows) >= maxSpreadsheetRows {
				break
			}
			if strings.Contains(line, "\t") {
				rows = append(rows, strings.Split(line, "\t"))
			} else if strings.TrimSpace(line) != "" {
				rows = append(rows, strings.Split(line, ","))
			}
		}
	}
	opts.Source = "xls"
	b, err := parseStatementRows(rows, opts)
	if err != nil {
		return b, err
	}
	b.Sheets = []string{"Sheet1"}
	b.SelectedSheet = "Sheet1"
	return b, nil
}

func spreadsheetHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
	var in struct {
		FileName      string `json:"fileName"`
		DataBase64    string `json:"dataBase64"`
		SheetName     string `json:"sheetName"`
		AccountID     string `json:"accountId"`
		DateOrder     string `json:"dateOrder"`
		AllowUnsigned bool   `json:"allowUnsigned"`
		OpeningPaise  *int64 `json:"openingPaise"`
		ClosingPaise  *int64 `json:"closingPaise"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid spreadsheet payload", 422)
		return
	}
	raw, err := base64.StdEncoding.DecodeString(in.DataBase64)
	if err != nil || len(raw) == 0 || len(raw) > maxSpreadsheetBytes {
		http.Error(w, "invalid or oversized spreadsheet (max 5 MB)", 422)
		return
	}
	opts := ImportOptions{
		AccountID:     in.AccountID,
		DateOrder:     in.DateOrder,
		AllowUnsigned: in.AllowUnsigned,
	}
	if in.OpeningPaise != nil {
		opts.HasOpening = true
		opts.OpeningPaise = *in.OpeningPaise
	}
	if in.ClosingPaise != nil {
		opts.HasClosing = true
		opts.ClosingPaise = *in.ClosingPaise
	}
	var b Batch
	if strings.HasSuffix(strings.ToLower(in.FileName), ".xls") {
		b, err = parseXLS(raw, opts)
	} else {
		b, err = parseXLSX(raw, in.SheetName, opts)
	}
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(b)
}

func ocrHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-PaisaBol") != "1" {
		http.Error(w, "Use the local app", 403)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
	var in struct {
		DataBase64 string `json:"dataBase64"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid OCR payload", 422)
		return
	}
	raw, err := base64.StdEncoding.DecodeString(in.DataBase64)
	if err != nil || len(raw) == 0 || len(raw) > maxSpreadsheetBytes {
		http.Error(w, "invalid or oversized image (max 5 MB)", 422)
		return
	}
	tesseractPath, err := exec.LookPath("tesseract")
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		json.NewEncoder(w).Encode(map[string]any{
			"ocrAvailable": false,
			"text":         "",
			"message":      "Local Tesseract OCR binary not found on PATH; paste or review extracted lines manually.",
		})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, tesseractPath, "stdin", "stdout", "-l", "eng", "--psm", "6")
	cmd.Stdin = bytes.NewReader(raw)
	out, err := cmd.Output()
	if err != nil {
		http.Error(w, "local OCR failed", 422)
		return
	}
	json.NewEncoder(w).Encode(map[string]any{
		"ocrAvailable": true,
		"text":         string(out),
	})
}
