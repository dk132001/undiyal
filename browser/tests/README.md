# Browser regression tests

Use Node 26 and installed Google Chrome. Run npm ci in this directory's parent (browser). Prepare the WASM engine, Go runtime and merchant assets following the browser build instructions before building.

- npm run test:full builds the static hosted app then runs the local checks.
- npm test reuses the existing out/ export. Rebuild after changing app code.
- npm run test:live runs guest and merchant flows against the public Vercel site. Keep the local export available for fixture initialization. Only static GET requests under the app URL are allowed through.
- node tests/voice.mjs --ta reruns Tamil voice review. Omit --ta for English.

Local checks include unit, AI gateway and quota tests, generated ICICI-style PDF reconciliation, encrypted backup integrity, desktop and mobile guest onboarding, CSV grouping and exceptions, corrections, reimport, vault isolation and simulated voice. Chromium generates microphone input. The test inspects WAV and language metadata and intercepts transcription with a fixed response. It does not evaluate speech recognition quality.

Each browser suite runs in a disposable profile. Never substitute private statements, persistent profiles, or the native ledger. Use fictional amounts only. Coverage excludes real mobile hardware, other browser engines and live provider availability.

The runner returns nonzero on failure. See test-results/local.json or test-results/live.json for per-suite status and elapsed milliseconds. Check that all expected suites finished before using partial reports. Browser suite counts are separate from Node test counts.

## Languages and providers

Install the additional engines once with node node_modules/playwright-core/cli.js install firefox webkit. Run npm run test:languages after building. This exercises the six welcome translations, five extra voice choices and example summary in Chrome, Firefox and WebKit with desktop and touch viewports. WebKit is a proxy for Safari. Physical phones require a separate device run.

npm run test:sarvam is a separate paid integration test. Supply SARVAM_API_KEY through the process environment. Use npm run test:sarvam -- en ta to limit languages. A full run makes up to 66 provider requests with fictional tea purchases. It checks Mayura script, Bulbul WAV, Saaras transcript, Dictate output, 105B amount and Prism category. Audio stays in memory. These calls go directly to Sarvam, independently of the browser gateway and its quotas. They do not measure native speaker accuracy.

GitHub Actions runs offline regression and language checks on browser pushes to main and pull requests. Only a manual run on main with metered enabled uses a repository secret named SARVAM_API_KEY. Never commit an env file or use a personal bank statement in CI.
