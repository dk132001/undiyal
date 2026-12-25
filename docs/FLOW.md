# Undiyal — Product Flow & Data Flow

This document describes how someone moves through Undiyal, where their data goes at each step, and how the repository itself is organised for development.

## 1. Product flow at a glance

```mermaid
flowchart TD
  S[Start — welcome empty state] -->|Import statement| R[Review sheet]
  S -->|Add an expense| Q[Quick Add]
  S -->|Try sample statement| R
  S -->|Open private session| P[Private statement review<br/>no ledger, no API]
  Q --> Q1[Manual · Text · Voice]
  Q1 --> R
  R -->|Save| F[First save?]
  F -->|Yes| I[Insights]
  F -->|No| T[Stay in current section]
  I --> G[Savings goal & scenario planner]
  I --> C[Ask Undiyal coach]
  G --> O[Overview · Insights · Transactions · Tools]
  C --> O
```

### Step 1 — Start

When there are no saved transactions, Undiyal shows a single welcome state instead of an empty dashboard:

- **Import statement** — opens Quick Add on the Import tab.
- **Add an expense** — opens Quick Add on the Manual tab.
- **Try sample statement** — loads `samples/demo-statement.csv` (a synthetic two-month statement for “ACME Technologies”) straight into Review.
- **Open private session** — opens the standalone statement reviewer, which never connects to the ledger or any API.

The welcome screen explains the four beats — **Add, Review, Insights, Save more** — so a first-time visitor knows what is about to happen.

### Step 2 — Add

Quick Add (`⌘K` on desktop, the center `+` on mobile) has four modes:

| Mode | Input | What happens |
| --- | --- | --- |
| Import | CSV, `.xlsx`/`.xls`, selectable-text PDF, or a scanned PDF via optional local OCR | Parsed into a **preview batch** — never saved directly. CSV/PDF extraction runs locally in the browser; spreadsheets are parsed by the Go API. |
| Manual | Amount, merchant, category, date, account | Saved immediately as one expense (first save jumps to Insights). |
| Text | A phrase such as “chai 20 rupees” | Sent to Sarvam `sarvam-105b` to produce an editable preview, then saved after confirmation. |
| Voice | Up to 25 seconds of audio | Transcribed by Sarvam `saaras:v4` (codemix) into the same preview. |

Imports support Indian bank statement conventions: debit/credit columns, signed amounts, DR/CR markers, “Withdrawal Amt./Deposit Amt.”, running balance columns, DD/MM/YYYY or ISO dates, and SMS-style rows. The preview flags ambiguous dates, untyped positive amounts and possible duplicates.

### Step 3 — Review

Nothing from a statement is saved until you press **Save** in the review sheet. The sheet lets you:

- See totals for withdrawals and deposits, classification coverage, and the highest-spend month.
- Expand **Category totals before review** and confirm or change categories per row (with local merchant memory).
- Expand **Bank description** to see the original narration, or use **Speak category** to say a category name (Tamil/English supported via `saaras:v4`).
- Review the **balance check** when a running-balance column or opening/closing balance is available; Undiyal derives the opening balance from the first row and verifies the closing balance. Mismatches are shown before saving.
- Decide whether to include credit/refund rows, review skipped rows and warnings, and resolve possible duplicates (keep, remove, or match against already-saved entries).
- Optionally request **Sarvam AI category suggestions** for unresolved rows after explicit consent. Only sanitized merchant hints leave the device; suggestions stay editable and are never auto-saved.
- **Save** the batch, which records it in the local ledger and makes it available to Insights. **Cancel** discards the draft.

After the first successful save, the app switches to **Insights** so the new data is immediately explained.

### Step 4 — Insights

The insights view is the “reveal” step. All headline numbers are computed locally:

- **Monthly review** card: net spending (refunds subtracted, transfers excluded), comparison with the previous month, possible recurring payments (similar amount/date across 3+ consecutive months), unusual payments (at least 3× the prior median and ₹500 higher), plus custom category types.
- **Spending Insights** card: coverage, repeated merchants, top category shares and plain-language bullets. By default it runs in **Offline** mode.
- **Explain in English / தமிழில் விளக்கு** (optional): sends only aggregate stats — top category percentages, previous-period trend, coverage and uncategorized count — to `sarvam-105b`. No merchant names, narrations, dates or exact amounts are included.
- **Trends** panel: month-over-month totals, category bars and a privacy-safe, totals-only share text.

### Step 5 — Save More

The **Savings Coach** sits on the Insights view:

- **Savings goal** — one editable goal per account view (the “All” view is independent): name, target and saved-so-far amounts.
- **Savings opportunities** — estimates what a 5%, 10%, 15% or 20% cut in repeated flexible spending could free up. Large outliers are excluded. Quick answers and the scenario maths run locally.
- **Ask Undiyal** — quick local chips (Top spend, How to save, Compare), plus optional **Speak** (record a question), **Ask Sarvam** (send the displayed question to `sarvam-105b`) and **Listen** (send the displayed answer, including amounts, to `bulbul:v3` for speech in English or Tamil). The UI states exactly what is sent before each call.

### Sections & navigation

Both desktop and mobile use the same four destinations:

| Section | Contents |
| --- | --- |
| **Overview** | Money out, money in, net cash flow, daily spending chart, top categories, links to Insights and Transactions. |
| **Insights** | Monthly review, Savings Coach, Spending Insights, Trends. |
| **Transactions** | Searchable, filterable ledger with edit, delete-to-trash and restore; desktop table and mobile cards. |
| **Tools** | Drawer with **Accounts, Budgets, Categories & Rules, Alerts, Trash, Security & Backup**, plus the link to the private session. Undo last import is available from the drawer header. |

On mobile the four destinations live in a sticky bottom bar with a center Quick Add button; on desktop they are a pill tab group in the header.

## 2. Data flow

```mermaid
flowchart LR
  subgraph Browser[Browser — 127.0.0.1:3000]
    UI[Next.js app]
    PDF[PDF.js / CSV parsing<br/>in the browser]
    K[Kanakku WASM<br/>merchant categories]
  end
  subgraph Go[Go API — 127.0.0.1:8081]
    API[Import · Ledger · Insights · Coach · Security]
    L[(backend/data/ledger.json<br/>or UNDIYAL_LEDGER)]
  end
  subgraph Sarvam[Sarvam AI — only on user action]
    S1[saaras:v4 STT]
    S2[sarvam-105b chat]
    S3[bulbul:v3 TTS]
  end

  UI -->|X-PaisaBol: 1| API
  UI --> PDF
  UI --> K
  API <--> L
  UI -.->|record audio| S1
  API -.->|text / aggregate stats / sanitized hints| S2
  API -.->|answer text| S3
```

### Privacy boundaries

| Data | Stays local? | Notes |
| --- | --- | --- |
| Statement files (CSV, Excel, PDF) | Yes | CSV/PDF parsing happens in the browser; Excel is parsed by the local Go API. No bank file is sent to Sarvam. |
| Ledger | Yes | `backend/data/ledger.json` (git-ignored), plaintext unless locked. Backup export is encrypted. |
| Duplicate checks, categorisation rules, balance checks, monthly insights | Yes | Pure local logic. |
| Audio recordings (voice entry, spoken categories, coach questions) | No, when recorded | Sent to `saaras:v4` only for the recording the user starts. |
| Text/voice expense phrases | No, for AI modes | Sent to `sarvam-105b` / `saaras:v4`; previews remain editable before saving. |
| Insight explanation | Aggregate only | No merchant names, raw narrations, dates or exact amounts. |
| Category suggestions | Minimised hints | Requires explicit consent; only sanitized merchant hints are sent. |
| Coach answer audio | Answer text incl. amounts | Sent to `bulbul:v3` only when the user presses Listen. |
| Private session | Fully local | Standalone page under `/private/`; no API calls, no storage. |

The Go API requires the `X-PaisaBol: 1` header on requests (sent by the app) and binds to `127.0.0.1` only. It is not an authenticated public API.

## 3. Repository & development flow

```text
edit → test → build → run locally → commit → push → CI
```

1. **Backend changes**: `go test ./...`, `go vet ./...`, `go build ./...` from `backend/`, then restart the API process.
2. **Frontend changes**: `node --experimental-strip-types --test app/input.test.ts`, `npx tsc --noEmit`, `npm.cmd run build` from `frontend/`.
3. **Run the whole app**: `powershell -ExecutionPolicy Bypass -File .\start.ps1` builds the backend binary and private page, builds Next with `UNDIYAL_API_URL=http://127.0.0.1:8081`, and starts both servers.
4. **CI** (`.github/workflows/ci.yml`) repeats the backend checks, frontend parser tests, typecheck and production build, and the private page build on every push and pull request.

### Local-only folders (git-ignored)

| Path | Why it is not published |
| --- | --- |
| `.env` | Holds the real `SARVAM_API_KEY`. `.env.example` is the template. |
| `_notes/` | Internal planning notes, event research and concept sketches. |
| `backend/data/` | Real local ledger and backups. |
| `frontend/public/private/`, `private/dist/`, `private/node_modules/` | Generated private-page assets. |
| `*.exe`, `.next*`, `node_modules/`, `*.pdf` | Build output and local binaries. |
| `*.csv` except `sample.csv` and `samples/demo-statement.csv` | Real statements stay private; only synthetic samples are committed. |

### Adding a new import format

1. Add a small synthetic fixture (never a real statement) to the tests beside the parser — `backend/*_test.go` for Go and `frontend/app/input.test.ts` for browser parsing.
2. Extend `backend/import.go` (or `spreadsheet.go` for workbooks) and return the same `Batch` preview shape.
3. Make sure skipped rows, warnings and the balance check are populated before any save.
4. Add a row in the review sheet only if the new format needs a user choice; otherwise the existing review flow handles it.

## 4. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Port 3000/8081 is busy` | An earlier dev server or another app is running | Stop it, or run the manual dev commands on free ports. |
| `start.ps1 cannot be loaded` | PowerShell execution policy | Run `powershell -ExecutionPolicy Bypass -File .\start.ps1`. |
| AI actions say `set SARVAM_API_KEY` | No key in the environment or `.env` | Copy `.env.example` to `.env` and add your key; imports and offline insights still work without it. |
| `/api/*` returns 500 after a manual build | Next was built without `UNDIYAL_API_URL` (defaults to `127.0.0.1:8080`) | Rebuild with `UNDIYAL_API_URL=http://127.0.0.1:8081` or use `start.ps1`. |
| Demo sample shows a balance mismatch | The sample CSV was edited by hand | Restore `samples/demo-statement.csv` from git. |
| Scanned PDF shows no rows | No selectable text and Tesseract is not installed | Install Tesseract on `PATH`, paste lines into the OCR review box, or export CSV. |
