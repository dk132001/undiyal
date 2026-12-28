# Undiyal (உண்டியல்)

[Open Undiyal](https://undiyal-two.vercel.app/undiyal/) · [Explore 21 fictional payments](https://undiyal-two.vercel.app/undiyal/?try=1) · [Watch the recorded Tamil walkthrough](https://dk132001.github.io/undiyal/walkthrough.html)

## Release progress · December 29

- Dashboard, merchant inbox and Insights now share a responsive layout with light and dark themes. Large transaction lists use pagination.
- Choose a speech language in merchant review. Undiyal asks you to confirm an unfamiliar category before using it. A short Tamil word can still be misheard. Try “இது மளிகை சாமான்கள்” for groceries.
- Live checks used synthetic speech and fictional data. Tamil and English each categorized 21 payments in one merchant group. The savings coach calculated ₹100 for a 10% reduction in ₹1,000 of food spending.
- Next up is a repeatable mobile benchmark for importing and saving 10,000 rows.

## Browser edition

Choose a private session to try Undiyal without saving history, or create an encrypted vault in this browser profile. No account required. Export a separate backup before clearing site data. The vault has no passphrase recovery.

- Try **Add an expense → Text** and enter “I spent fifty rupees on tea today.” Check the ₹50 preview before saving. Common single English purchases are parsed locally.
- **Voice** offers examples in English and ten Indian languages. Enable Sarvam for the tab, record, then stop and review. The example picker changes the suggested wording. Speech detection is automatic. The full interface has six languages.
- Review payments by merchant, correct categories and plan spending until payday. Planned income never creates a bank credit.
- Optional AI sends selected text, speech, hints or summaries through the server to Sarvam. Saaras transcribes recordings, 105B extracts expenses and explains spending, Bulbul reads answers, Prism suggests categories, Dictate produces editable notes and Mayura translates guidance. Limits apply.

[Browser source and build steps](browser/README.md)

## Earlier desktop edition


## The flow

**Start → Add → Review → Insights → Save More**

| 1. Start | 2. Review |
| --- | --- |
| ![Start screen](docs/screenshots/01-start.png) | ![Review sheet](docs/screenshots/02-review.png) |
| First run opens on a single welcome state. Import a statement, add an expense, or load the synthetic demo statement. | Imports land in a review sheet first: categories, skipped rows, possible duplicates, deposits/refunds and a balance check. Nothing is saved until you press Save. |

| 3. Insights | 4. Save more |
| --- | --- |
| ![Insights screen with Talk to Undiyal](docs/screenshots/03-insights.png) | ![Savings goal, opportunities and spending insights](docs/screenshots/04-insights-detail.png) |
| After the first save, Undiyal jumps straight to Insights: the one-tap **Talk to Undiyal** card, then net spend vs the previous month, recurring payments, unusual charges and top categories. | Set one goal, test a 5–20% cut in repeated flexible spending, and read the local spending insights — or tap **Talk to Undiyal** to hear the answer in English or any of 10 Indian languages. |

More views: [Talk to Undiyal answering in Hindi](docs/screenshots/09-talk-undiyal-hindi.png) · [Overview](docs/screenshots/05-overview.png) · [Tools & Settings](docs/screenshots/06-tools.png) · [Mobile overview](docs/screenshots/07-mobile-overview.png) · [Mobile insights](docs/screenshots/08-mobile-insights.png)

```mermaid
flowchart LR
  A[Start<br/>empty state + sample] --> B[Add<br/>statement, text or voice]
  B --> C[Review<br/>categories · duplicates · balance check]
  C -->|first save| D[Insights<br/>spend · trends · anomalies]
  D --> E[Save More<br/>voice coach · goal · scenario cut]
  C -.->|nothing saved yet| C
```

See [docs/FLOW.md](docs/FLOW.md) for the complete user flow, data flow and privacy boundaries, and [docs/LOW_LEVEL_DESIGN.md](docs/LOW_LEVEL_DESIGN.md) for the low-level technical design (architecture, data model, parser, insights algorithms, Sarvam contracts, security and limits).

## What it does

- **Guided first run** — a welcome screen instead of an empty dashboard, with **Try sample statement** (a synthetic four-month, Sep–Dec 2026 statement in `samples/demo-statement.csv`, balance-checked to the paisa) so anyone can see the whole flow in under a minute.
- **One-tap Talk to Undiyal** — at the top of Insights (and as a floating mic on mobile), one tap records your question, transcribes it with `saaras:v4`, routes it through `sarvam-105b`, computes the answer locally, and speaks it with `bulbul:v3` — showing **Listening → Thinking → Speaking**, your transcript and the exact figures while it talks. Answers are available in English and 10 Indian languages (Hindi, Bengali, Tamil, Telugu, Gujarati, Kannada, Malayalam, Marathi, Punjabi, Odia); the answer language follows your voice transcript's script or the selector. For languages other than English and Tamil, the locally computed answer is translated by `sarvam-105b` and refused if any rupee figure changes. Suggested prompts and typed questions are there too, and replay is one tap.
- **Statement import, reviewed before saving** — CSV, Excel (`.xlsx`/`.xls`) and selectable-text PDF. The review sheet shows withdrawals, deposits/refunds, skipped rows, possible duplicates, untyped-amount warnings and a running-balance check. Password-protected PDFs are asked for a password locally and never store it.
- **Manual, text or voice entry** — add one expense with the Quick Add sheet (`⌘K` on desktop), type “chai 20 rupees”, or speak it.
- **Offline-first insights** — monthly review with previous-month comparison, top categories, repeat merchants, possible recurring payments, unusual payments and a category coverage score. These calculations run locally with no AI call.
- **Savings goal and opportunities** — one goal per account view, plus a 5–20% cut scenario (10% default) built from repeated flexible spending; the same percentage feeds the Talk to Undiyal answers.
- **A real ledger** — search, category filters, “needs review” filter, edit/delete/restore, undo last import, multiple accounts with opening balances.
- **Tools drawer** — Accounts, Budgets, Categories & Rules, Alerts, Trash, Security & Backup (passphrase lock and encrypted backup export/restore) and a link to a **private review session** that never touches the ledger.
- **Desktop and mobile** — the same `Overview · Insights · Transactions · Tools` sections, with a thumb-friendly bottom bar on mobile.

## Sarvam AI used

Undiyal integrates **three** Sarvam AI models, all optional and all behind explicit user action:

| Model | Where it is used | What leaves your machine |
| --- | --- | --- |
| `saaras:v4` (speech-to-text, codemix) | Voice expense entry, spoken category pick, **Talk to Undiyal** mic | Only the audio clip you record (capped at 25 seconds). |
| `sarvam-105b` | Text entry parsing (“chai 20 rupees”), explaining insights, routing **Talk to Undiyal** questions and typed Ask / prompt-chip questions to a local intent, translating the computed answer for the 9 Indian languages other than Tamil, optional category suggestions for unresolved rows | The text you type or ask; the computed answer text including rupee amounts for translation; aggregate-only insight stats (no merchant names, amounts or dates); sanitized merchant hints for category suggestions. |
| `bulbul:v3` (text-to-speech) | **Talk to Undiyal** auto-speak and Replay / Listen | The answer text currently shown, including amounts, in English or any of 10 Indian languages. |

Everything else — CSV/PDF/Excel parsing, duplicate checks, categorisation rules, balance checks, monthly insights and the savings scenario maths — runs locally. Without a `SARVAM_API_KEY`, the app still works offline; AI actions simply show a clear error.

## Privacy model

- **Local by default.** The Go API stores the ledger at `backend/data/ledger.json` (or `UNDIYAL_LEDGER`). No hosted database, analytics, telemetry or external fonts.
- **Consent gates.** Every Sarvam call is triggered by a button you press (one tap runs the disclosed voice loop: mic → `saaras:v4` → `sarvam-105b` → local answer → `sarvam-105b` translation when needed → `bulbul:v3`); the UI states exactly what is sent. The insights explanation sends only aggregate percentages and trends, never raw transactions.
- **Optional lock and backup.** Set a passphrase to lock Undiyal, and export/import an encrypted `undiyal-backup-v1` backup.
- **Private session.** `private/` is a standalone statement viewer, bundled to `/private/index.html`, that never connects to the ledger or any API. Open it from the welcome screen or the Tools drawer.
- **What not to commit.** `.env`, real statements and `backend/data/` are git-ignored. Only the synthetic CSV files (`sample.csv`, `samples/demo-statement.csv`) are published.

> [!WARNING]
> This is a single-user, loopback-only app. The main ledger is plaintext JSON on disk unless you enable the passphrase lock. Run the servers only on `127.0.0.1` and do not expose them to a network.

## Getting started

**Prerequisites:** Go 1.27.5, Node.js 22.13+ (tested on Node 26), npm.

```powershell
git clone https://github.com/dk132001/undiyal.git
cd undiyal

# 1. Optional: enable Sarvam AI calls (offline flow works without a key)
Copy-Item .env.example .env
#    then set SARVAM_API_KEY=... in .env

# 2. Install dependencies
cd frontend
npm.cmd ci
cd ..

# 3. Build and start both servers (API :8081, web :3000)
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

Open <http://127.0.0.1:3000>. The API listens on `127.0.0.1:8081` and Next.js proxies `/api/*` to it; `UNDIYAL_API_URL` is read at build time, which `start.ps1` sets for you. `start.ps1` also builds the private-session page into `frontend/public/private`.

No `.env`? Use **Try sample statement** or add an expense manually — everything except cloud AI features works offline.

### Manual development

```powershell
# Terminal 1 — backend
cd backend
$env:UNDIYAL_ADDR = "127.0.0.1:8081"
go run .

# Terminal 2 — frontend
cd frontend
$env:UNDIYAL_API_URL = "http://127.0.0.1:8081"
npm.cmd run dev
```

## Tests

```powershell
# Backend
cd backend
go test ./...
go vet ./...

# Frontend parser tests
cd frontend
node --experimental-strip-types --test app/input.test.ts
npx tsc --noEmit
npm.cmd run build
```

CI runs the same checks on every push and pull request — see [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Project structure

```text
undiyal/
├─ backend/                 Go API: import, ledger, insights, coach, security
│  ├─ main.go               Routes, request guards, static JSON ledger persistence
│  ├─ import.go             CSV parsing, debit/credit columns, balance checks
│  ├─ spreadsheet.go        XLSX/XLS import and optional local Tesseract OCR
│  ├─ sarvam.go             saaras:v4 speech-to-text and sarvam-105b text parsing
│  ├─ statement_ai.go       Optional consent-gated category suggestions
│  ├─ insights.go           Monthly review and aggregate-only AI explanation
│  ├─ coach.go, patterns.go Savings goal, Talk to Undiyal routing/translation/speech, recurring/anomaly checks
│  └─ security.go           Passphrase lock and encrypted backup
├─ frontend/                Next.js 16 App Router UI
│  ├─ app/page.tsx          Single-page app: welcome, review, Overview/Insights/Transactions
│  ├─ app/components/       Bento overview, insights, VoiceCoach, SavingsCoach, tools drawer
│  ├─ app/input.ts          Local CSV/PDF extraction and WAV capture helpers
│  ├─ app/kanakku/          Local merchant categorisation rules
│  └─ public/               kanakku.wasm, merchants.txt, built private page (ignored)
├─ private/                 Standalone no-save statement review page
├─ samples/demo-statement.csv  Synthetic Sep–Dec 2026 statement for the demo button
├─ sample.csv               Small synthetic sample for parser checks
├─ start.ps1                One-command build and local start
└─ docs/                    FLOW.md, LOW_LEVEL_DESIGN.md and screenshots
```

## Known limits

- CSV/PDF parsing is rule-based and built around common Indian bank layouts; always review the preview, balance check and skipped rows. Scanned PDFs need local Tesseract OCR or CSV export.
- A single Go process should own a ledger file at a time. There is no authentication or multi-user isolation; it is a local, single-user tool.
- The app UI and offline insights ship English and Tamil. **Talk to Undiyal** answers are also available in 10 Indian languages (Hindi, Bengali, Tamil, Telugu, Gujarati, Kannada, Malayalam, Marathi, Punjabi, Odia) plus English; languages other than English and Tamil are translated by `sarvam-105b` and fall back to the English answer with an inline note if translation fails or drops a rupee figure. Import preview classification runs in the browser via the bundled local Kanakku WASM classifier.

## License

[MIT](LICENSE)
