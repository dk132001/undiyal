# Undiyal browser build

Run from this directory with Node 24 and Git. The local engine is a snapshot of the Go WebAssembly build used by the live app. Restore the remaining static assets from the public Pages release.

~~~sh
git fetch origin gh-pages
git -C .. archive 356ab40514f3aeb6cc0be663f0b055b1c08d9726 kanakku.wasm merchants.txt ocr groceries.wav | tar -x -C public
npm ci
node --experimental-strip-types --test app/*.test.ts
npm run build
~~~

Serve out/ at /undiyal/ using localhost or HTTPS. Local AI keys are optional and session-only. For a hosted build set NEXT_PUBLIC_HOSTED_AI=1 before building and serve the output at the same path with the api/ gateway mounted at /api. The gateway requires server-only SARVAM_API_KEY, QUOTA_SECRET and a dedicated KV_REST_API_URL and KV_REST_API_TOKEN. Never expose these values in client code. The hosted gateway enforces per-network and global estimated spending limits. Run node --test test-gateway.mjs test-quota.mjs for offline gateway checks.

The demo uses fictional data and recorded Tamil replay. Live voice requires microphone permission and AI consent. Private mode loses financial history on reload. Vault storage is tied to the exact site and browser profile. Ledger backups exclude payday settings and upcoming reminders.
