# Undiyal browser edition

[Open the fictional session](https://dk132001.github.io/undiyal/?try=1) or [start blank](https://dk132001.github.io/undiyal/). This is the Next.js client for the no-storage deployment. It is separate from the local disk-backed app.

- **Overview** includes Can I buy it?, a weekly savings challenge and links to SEBI and two personal finance books. The calculator is local and uses paise. It uses the selected month across all accounts and ignores credits, including refunds. Use the fields to account for unpaid bills and savings you want to protect.
- **Review merchants → Suggest with Prism** sends the typed purchase hint and category labels to the Decisions API. Review the confidence and confirm. Never enter names or account identifiers.
- **Translate with Mayura** sends only generic guidance text and a language code. Amounts stay in the browser.
- **Quick Add → Sarvam Text → Dictate expense** sends an audio clip to Dictate. Review and edit the returned text before previewing expenses through 105B.
- **Optional AI key** is session-only. The Tamil replay is recorded. Live AI features send data to Sarvam, subject to their policies. Never build a shared key into public assets.

## Rebuild the UI

From this directory in a clean checkout with Node 24+, fetch the pinned release assets from the public Pages branch. This reuses the existing WebAssembly engine, local merchant database, OCR libraries and recorded example. Use a temporary directory outside the source tree.

```sh
git fetch origin gh-pages
git -C .. archive 356ab40514f3aeb6cc0be663f0b055b1c08d9726 engine.wasm wasm_exec.js kanakku.wasm merchants.txt ocr groceries.wav | tar -x -C public
npm ci
node --experimental-strip-types --test app/afford.test.ts
npm run build
```

Serve out under /undiyal/. Preserve the Pages release CSP, the separate private reviewer and the demo files when deploying. Never publish local inputs, credentials or test recordings.
