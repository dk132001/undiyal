// Standalone regression against a static build. Fresh Chromium context only.
// No .env, API key, external requests, recordings, uploads or desktop ledger.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { server } from "./site.mjs";
import {
  passphrase,
  date,
  upload,
  button,
  pass,
  onboarding,
  total,
  unlock,
} from "./fixtures.mjs";
const blocked = [],
  errors = [];
let browser;
try {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = process.argv.includes("--production")
    ? "https://undiyal-two.vercel.app/undiyal/"
    : "http://127.0.0.1:" + server.address().port + "/undiyal/";
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 960, height: 900 },
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(40000);
  context.on("page", (page) =>
    page.on("pageerror", (err) => errors.push(err.name)),
  );
  await context.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && req.url().startsWith(url))
      return route.continue();
    if (
      req.method() === "POST" &&
      req.url() === new URL("/api/ai?route=%2Fspeech-to-text", url).href
    ) {
      const bytes = req.postDataBuffer();
      const locale = process.argv.includes("--ta") ? "ta-IN" : "en-IN";
      assert.ok(bytes.includes("RIFF") && bytes.includes(locale));
      return route.fulfill({
        json: {
          transcript: locale === "ta-IN" ? "இது மளிகை சாமான்கள்." : "Groceries.",
          language_code: locale,
        },
      });
    }
    blocked.push(req.method());
    return route.abort();
  });
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    return page;
  };
  const page = await open();

  await button(page, "Create vault").click();
  await pass(page).fill(passphrase);
  await page.getByLabel("Confirm passphrase", { exact: true }).fill(passphrase);
  await button(page, "Create vault").click();
  await onboarding(page);
  await button(page, "Enable Sarvam AI").click();
  await button(page, "Use for this tab").click();
  await button(page, "Import statement").click();
  await upload(page, [65, 70, 75]);
  await page.getByRole("button", { name: /^Save ₹210/ }).click();
  await page.locator(".inbox-link").first().click();
  const hub = page.locator("main>.merchantHub").first();
  await hub.locator(".rapidStart").click();
  const rapid = hub.locator('section[aria-label="Rapid voice review"]');
  await rapid
    .getByLabel("Rapid review language")
    .selectOption(process.argv.includes("--ta") ? "ta" : "en");
  const mic = rapid.locator("button[aria-pressed]").first();
  await mic.click();
  await page.waitForTimeout(1300);
  await mic.click();
  try {
    await rapid
      .getByText(/End of queue|வரிசை முடிந்தது/)
      .waitFor({ timeout: 20000 });
  } catch (e) {
    console.log((await rapid.innerText()).slice(0, 330), blocked);
    throw e;
  }
  console.log("advanced", await rapid.locator("[aria-live]").innerText());
  await hub.locator("footer button").click();
  await button(page, "Undo merchant change").waitFor();
  await page.reload();
  await unlock(page);
  await total(page, "₹210.00");
  await page.keyboard.press("Control+k");
  await button(page, "Import CSV/PDF").click();
  await upload(page, [65, 70, 75, 85]);
  await page.getByRole("button", { name: /Skip 3 duplicates/ }).click();
  const cat = page.locator("input[aria-label=Category]");
  if (!(await cat.first().isVisible()))
    await page
      .locator("summary")
      .filter({ hasText: /Individual payments/ })
      .last()
      .click();
  await cat.first().waitFor();
  assert.equal(await cat.count(), 1);
  assert.equal(await cat.inputValue(), "Groceries");
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
