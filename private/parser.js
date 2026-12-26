const DATE_HEAD_RE = /^(?:\d{1,4}\s+)?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}[\/.-]\d\d[\/.-]\d\d|\d{1,2}[\s-][A-Za-z]{3},?[\s-]\d{2,4})\b/;
const PDF_ROW_RE = /^(?:\d{1,4}\s+)?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}[\/.-]\d\d[\/.-]\d\d|\d{1,2}[\s-][A-Za-z]{3},?[\s-]\d{2,4})\s+(.+?)\s+(?:₹\s*|INR\s*|Rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)\s*\(?(DR|CR|Debit|Credit)\)?(?:\b|$)/i;
const TRAILING_NUM_RE = /\s*(?:₹\s*|INR\s*|Rs\.?\s*)?([+-]?\s*[\d,]+\.\d{1,2})\s*\(?(DR|CR|Debit|Credit)?\)?$/i;
const SKIP_DESC_RE = /^(?:b\/f|c\/f|brought\s+forward|carried\s+forward|opening\s+balance|closing\s+balance)\b/i;
function parseAmountNum(s) {
    const n = Number(s.replace(/[,+\s]/g, ""));
    return Number.isFinite(n) ? n : 0;
}
function mergeMultilinePdfRows(rowTexts) {
    const merged = [];
    for (const raw of rowTexts) {
        const text = raw.trim().replace(/\s+/g, " ");
        if (!text)
            continue;
        if (DATE_HEAD_RE.test(text)) {
            merged.push(text);
        }
        else if (merged.length > 0 &&
            DATE_HEAD_RE.test(merged[merged.length - 1]) &&
            !/^(opening|closing|total|balance|statement|page\s+\d)/i.test(text) &&
            !PDF_ROW_RE.test(merged[merged.length - 1])) {
            merged[merged.length - 1] = `${merged[merged.length - 1]} ${text}`;
        }
        else {
            merged.push(text);
        }
    }
    return merged;
}
// ICICI's text stream emits date, mode, wrapped particulars, amount, balance.
// Keep the stream order. Sorting these fragments by baseline interleaves transactions.
export function parseIciciPages(pages) {
    const csv = ["Date,Description,Amount,Type,Balance"];
    let previous;
    let openingPaise;
    let detected = false;
    const fail = () => { throw Error("ICICI statement columns or balances do not reconcile. Please use the bank CSV."); };
    for (const page of pages) {
        const cells = page.filter(c => c.s.trim());
        const start = cells.findIndex((c, i) => c.s.trim() === "DATE" &&
            cells.slice(i + 1, i + 6).map(t => t.s.trim()).join(" ") === "MODE** PARTICULARS DEPOSITS WITHDRAWALS BALANCE");
        if (start < 0) {
            if (detected && cells.some(c => /^\d\d-\d\d-\d{4}$/.test(c.s.trim())))
                fail();
            continue;
        }
        detected = true;
        const [date, , desc, deposit, withdraw, balance] = cells.slice(start, start + 6);
        let row;
        for (const { x, s } of cells.slice(start + 6)) {
            const value = s.trim();
            if (Math.abs(x - date.x) < 4 && /^\d\d-\d\d-\d{4}$/.test(value)) {
                if (row)
                    fail();
                row = { date: value, parts: [] };
                continue;
            }
            if (!row || x < desc.x - 4)
                continue;
            if (x < deposit.x - 12) {
                row.parts.push(value);
                continue;
            }
            if (!/^[\d,]+\.\d{2}$/.test(value))
                fail();
            const paise = Math.round(Number(value.replaceAll(",", "")) * 100);
            if (x < balance.x - 12) {
                if (row.amount !== undefined)
                    fail();
                row.amount = paise;
                row.type = x < withdraw.x - 4 ? "CR" : "DR";
                continue;
            }
            const narration = row.parts.join("").trim();
            if (row.amount === undefined && previous === undefined && /^B\/F$/i.test(narration)) {
                openingPaise = previous = paise;
                row = undefined;
                continue;
            }
            if (!row.amount || previous === undefined || !narration ||
                previous + (row.type === "CR" ? row.amount : -row.amount) !== paise)
                return fail();
            csv.push([row.date, narration, (row.amount / 100).toFixed(2), row.type, (paise / 100).toFixed(2)]
                .map(v => '"' + v.replaceAll('"', '""') + '"').join(","));
            previous = paise;
            row = undefined;
        }
        if (row)
            fail();
    }
    return detected ? { csv: csv.join("\n"), openingPaise, closingPaise: previous, matched: csv.length - 1, omitted: 0, omittedRows: [] } : null;
}
export function parsePdfLines(rowTexts, allowUnsigned = false) {
    const lines = ["Date,Description,Amount,Type"];
    const omittedRows = [];
    let matched = 0;
    let omitted = 0;
    const prepared = mergeMultilinePdfRows(rowTexts);
    let prevBalance = null;
    for (const text of prepared) {
        const m = text.match(PDF_ROW_RE);
        if (m) {
            const cleanDate = m[1].replace(",", "");
            const desc = m[2].trim();
            if (SKIP_DESC_RE.test(desc)) {
                omitted++;
                if (omittedRows.length < 25)
                    omittedRows.push(text.slice(0, 120));
                continue;
            }
            matched++;
            lines.push([cleanDate, desc, m[3], m[4]]
                .map((v) => '"' + v.replaceAll('"', '""') + '"')
                .join(","));
            continue;
        }
        if (allowUnsigned) {
            const dm = text.match(DATE_HEAD_RE);
            if (dm) {
                const cleanDate = dm[1].replace(",", "");
                let rest = text.slice(dm[0].length).trim();
                const trailing = [];
                for (let k = 0; k < 2; k++) {
                    const tm = rest.match(TRAILING_NUM_RE);
                    if (!tm)
                        break;
                    trailing.unshift({
                        amt: tm[1].replace(/\s+/g, ""),
                        marker: (tm[2] || "").toUpperCase(),
                    });
                    rest = rest.slice(0, rest.length - tm[0].length).trim();
                }
                if (trailing.length > 0) {
                    const desc = rest || "Bank Transaction";
                    if (SKIP_DESC_RE.test(desc)) {
                        // Track B/F opening balance for subsequent DR/CR direction inference!
                        prevBalance = parseAmountNum(trailing[trailing.length - 1].amt);
                        omitted++;
                        if (omittedRows.length < 25)
                            omittedRows.push(text.slice(0, 120));
                        continue;
                    }
                    // If 2 trailing decimal numbers: first is transaction amount, last is running balance.
                    let txAmt = trailing[0].amt;
                    let typ = trailing[0].marker;
                    if (trailing.length === 2) {
                        const curBal = parseAmountNum(trailing[1].amt);
                        if (!typ && prevBalance !== null) {
                            typ = curBal > prevBalance ? "CR" : "DR";
                        }
                        prevBalance = curBal;
                    }
                    if (!typ) {
                        typ = txAmt.startsWith("+") ? "CR" : "DR";
                    }
                    const cleanAmt = txAmt.replace(/^[+-]/, "");
                    matched++;
                    lines.push([cleanDate, desc, cleanAmt, typ]
                        .map((v) => '"' + v.replaceAll('"', '""') + '"')
                        .join(","));
                    continue;
                }
            }
        }
        omitted++;
        if (omittedRows.length < 25) {
            omittedRows.push(text.length > 120 ? text.slice(0, 117) + "..." : text);
        }
    }
    return { csv: lines.join("\n"), matched, omitted, omittedRows };
}
function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
}
export async function statementFile(file, options) {
    if (file.size > 5 * 1024 * 1024)
        throw Error("Choose a file smaller than 5 MB.");
    if (/\.csv$/i.test(file.name)) {
        return {
            kind: "csv",
            fileName: file.name,
            body: file,
            isPdf: false,
            omitted: 0,
            omittedRows: [],
        };
    }
    if (/\.(xlsx|xls)$/i.test(file.name)) {
        const buf = new Uint8Array(await file.arrayBuffer());
        return {
            kind: "spreadsheet",
            fileName: file.name,
            dataBase64: bytesToBase64(buf),
            isPdf: false,
            omitted: 0,
            omittedRows: [],
        };
    }
    if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
        const buf = new Uint8Array(await file.arrayBuffer());
        return {
            kind: "scan",
            fileName: file.name,
            dataBase64: bytesToBase64(buf),
            isPdf: false,
            omitted: 0,
            omittedRows: [],
        };
    }
    if (!/\.pdf$/i.test(file.name))
        throw Error("Choose a CSV, PDF, XLSX/XLS, or scan image.");
    const pdf = await import("./pdf.min.mjs");
    pdf.GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.min.mjs", import.meta.url).toString();
    const task = pdf.getDocument({
        data: await file.arrayBuffer(),
        password: options?.password,
        isEvalSupported: false,
    });
    try {
        const doc = await task.promise;
        if (doc.numPages > 60)
            throw Error("Use a PDF of at most 60 pages.");
        const rowTexts = [];
        const pages = [];
        for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n), content = await page.getTextContent();
            const stream = [];
            pages.push(stream);
            const rows = new Map();
            for (const t of content.items) {
                if (!("str" in t))
                    continue;
                stream.push({ x: t.transform[4], s: t.str });
                const y = Math.round(t.transform[5]);
                const key = [y, y - 1, y + 1, y - 2, y + 2, y - 3, y + 3, y - 4, y + 4].find((k) => rows.has(k)) ?? y;
                const row = rows.get(key) ?? [];
                row.push({ x: t.transform[4], s: t.str });
                rows.set(key, row);
            }
            for (const row of [...rows.entries()]
                .sort((a, b) => b[0] - a[0])
                .map((e) => e[1])) {
                rowTexts.push(row
                    .sort((a, b) => a.x - b.x)
                    .map((t) => t.s)
                    .join(" "));
            }
        }
        const parsed = parseIciciPages(pages) ?? parsePdfLines(rowTexts, options?.allowUnsigned ?? true);
        if (parsed.openingPaise === undefined && /^"[^"]+","(?:B\/F|[\d,.]+)","/im.test(parsed.csv)) {
            throw Error("Possible running balances in place of payments. Use the bank CSV to avoid incorrect totals.");
        }
        if (parsed.matched === 0) {
            if (rowTexts.length === 0) {
                return {
                    kind: "scan",
                    fileName: file.name,
                    isPdf: true,
                    omitted: 0,
                    omittedRows: [],
                };
            }
            throw Error(`No marked debit/credit rows found (${parsed.omitted} PDF rows omitted). Try a bank CSV or an unlocked text PDF with amount followed by DR or CR.`);
        }
        return {
            kind: "pdf",
            fileName: file.name,
            body: parsed.csv,
            openingPaise: parsed.openingPaise, closingPaise: parsed.closingPaise,
            isPdf: true,
            omitted: parsed.omitted,
            omittedRows: parsed.omittedRows,
        };
    }
    catch (e) {
        const err = e;
        if (err?.name === "PasswordException") {
            if (err.code === 2)
                throw Error("INCORRECT_PDF_PASSWORD");
            throw Error("PDF_PASSWORD_REQUIRED");
        }
        throw e;
    }
    finally {
        await task.destroy();
    }
}
