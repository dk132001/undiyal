# Undiyal Private

Review one statement without creating a saved profile. This standalone page never starts the regular app or connects to the ledger. It uses local PDF.js and Papa Parse assets, displays deposits and withdrawals, and lets you correct category groups for the current tab. No server API, telemetry, cloud speech, external fonts, or API key is required.

## Run as a website

With Node 22.13+ or a current Node LTS, run these commands from this folder.

```sh
npm ci --ignore-scripts
npm run build
node serve.mjs
```

Open http://127.0.0.1:3010/ or deploy the contents of dist on a dedicated static origin with HTTPS and JavaScript MIME types for .mjs files. Keep the content security policy intact. Use no request logging if host metadata must also be kept private.

## Run as an unpacked Chromium extension

Build as above, then open chrome://extensions and select Developer mode, Load unpacked, and the dist folder. Click the extension action to open a private tab. No storage, browsing history or host permissions are requested. This is a session-only page, not an incognito browser.

## Verify

Use a synthetic CSV with Date, Description, Debit and Credit headers, or Amount and Type (DR/CR). The parser also supports selectable text PDFs including the ICICI column layout with running balances. Limit 5 MB. Always check omitted lines and totals. Scanned or locked PDFs are unsupported.

Inspect Network and Application in DevTools during import. Only static app assets should load, with no statement uploads, storage writes or cookies. Change a category and end the session, refresh or close the tab. The next session starts empty.

The app does not persist statement contents. This does not guarantee erasure of operating-system memory, browser history, the original file, or traces made by other extensions or a hosting provider. Existing regular-mode records remain separate.
