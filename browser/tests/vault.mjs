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
async function firstImport(page, category) {
  await button(page, "Import statement").click();
  await upload(page, [65, 70, 75]);
  const hub = page.locator(".merchantHub").last();
  await hub.waitFor();
  if (!(await hub.evaluate((el) => el.open)))
    await hub.locator(":scope > summary").click();
  const merchant = hub.locator(".merchantLine").first();
  assert.match(
    await merchant.locator(":scope > details > summary").innerText(),
    /Corner Basket.*3 payments/is,
  );
  await merchant.locator(".merchantPick select").selectOption(category);
  await hub.locator("footer button").click();
  await page.getByRole("button", { name: /^Save ₹210\.00/ }).click();
  await total(page, "₹210.00");
}
async function stored(page) {
  return page.evaluate(async (secret) => {
    if (localStorage.length || sessionStorage.length || document.cookie)
      throw Error("Unexpected web storage");
    const dbs = await indexedDB.databases();
    const records = [];
    const query = (req) =>
      new Promise((ok, no) => {
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
    for (const info of dbs) {
      if (info.name !== "undiyal-personal-vault")
        throw Error("Unexpected IndexedDB database");
      const db = await query(indexedDB.open(info.name));
      try {
        for (const store of db.objectStoreNames) {
          if (store !== "vault") throw Error("Unexpected IndexedDB store");
          const rows = await query(
            db.transaction(store).objectStore(store).getAll(),
          );
          for (const row of rows) {
            if (
              Object.keys(row).sort().join(",") !==
                "ciphertext,iv,revision,salt,version" ||
              row.version !== 1 ||
              !Number.isSafeInteger(row.revision) ||
              row.revision <= 0 ||
              !(row.ciphertext instanceof ArrayBuffer) ||
              row.ciphertext.byteLength < 16 ||
              !(row.iv instanceof Uint8Array) ||
              row.iv.length !== 12 ||
              !(row.salt instanceof Uint8Array) ||
              row.salt.length !== 16
            )
              throw Error("Unexpected encrypted record format");
            if (
              /Corner Basket|cornerbasket@demo|Groceries|fictional\.csv/i.test(
                new TextDecoder().decode(row.ciphertext),
              )
            )
              throw Error("Plaintext financial content in stored bytes");
            const contents = JSON.stringify(row, (_, value) => {
              if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
                return Array.from(new Uint8Array(value.buffer || value));
              }
              return value;
            });
            if (
              contents.includes(secret) ||
              /Corner Basket|cornerbasket@demo|Groceries|fictional\.csv/i.test(
                contents,
              )
            )
              throw Error("Plaintext marker in stored data");
            const hash = await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(contents),
            );
            records.push({
              revision: row.revision,
              digest: Array.from(new Uint8Array(hash)),
            });
          }
        }
      } finally {
        db.close();
      }
    }
    return { count: dbs.length, records };
  }, passphrase);
}
const blocked = [],
  errors = [];
let browser;
try {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = process.argv.includes("--production")
    ? "https://undiyal-two.vercel.app/undiyal/"
    : "http://127.0.0.1:" + server.address().port + "/undiyal/";
  browser = await chromium.launch({ channel: "chrome", headless: true });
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
    blocked.push(req.method());
    return route.abort();
  });
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    return page;
  };
  const page = await open();
  await button(page, "Continue privately").click();
  await onboarding(page);
  await firstImport(page, "Dining");
  assert.equal(
    (await stored(page)).count,
    0,
    "Guest must not create IndexedDB storage",
  );
  await page.reload();
  await button(page, "Create vault").click();
  await pass(page).fill(passphrase);
  await page
    .getByLabel("Confirm passphrase", { exact: true })
    .fill(randomUUID());
  await button(page, "Create vault").click();
  await page.getByRole("alert").first().waitFor();
  assert.equal(
    (await stored(page)).count,
    0,
    "Mismatch must never create a vault",
  );
  await page.getByLabel("Confirm passphrase", { exact: true }).fill(passphrase);
  await button(page, "Create vault").click();
  await onboarding(page);
  await firstImport(page, "Groceries");
  const before = await stored(page);
  assert.equal(before.count, 1);
  assert.equal(before.records.length, 1);
  console.log(
    "PASS blank guest, fresh vault, onboarding, CSV and bulk correction, encrypted record shape",
  );
  await page.reload();
  await button(page, "Unlock vault").click();
  await pass(page).fill(randomUUID());
  await button(page, "Unlock vault").click();
  await page.getByRole("alert").first().waitFor();
  assert.equal(await button(page, "Insights").count(), 0);
  assert.deepEqual(
    await stored(page),
    before,
    "Failed unlock changed stored data",
  );
  await pass(page).fill(passphrase);
  await button(page, "Unlock vault").click();
  await total(page, "₹210.00");
  console.log(
    "PASS reload locked, failed unlock preserved data, correct unlock restored totals",
  );
  const stale = await open();
  await unlock(stale);
  await total(stale, "₹210.00");
  await page.keyboard.press("Control+k");
  await button(page, "Import CSV/PDF").click();
  await upload(page, [65, 70, 75, 85]);
  await page.getByRole("button", { name: /Skip 3 duplicates/ }).click();
  const category = page.locator("input[aria-label=Category]");
  if (!(await category.first().isVisible()))
    await page
      .locator("summary")
      .filter({ hasText: /Individual payments/ })
      .last()
      .click();
  await category.first().waitFor();
  assert.equal(await category.count(), 1);
  assert.equal(await category.inputValue(), "Groceries");
  await page.getByRole("button", { name: /^Save ₹85\.00/ }).click();
  await total(page, "₹295.00");
  const after = await stored(page);
  assert.ok(
    after.records[0].revision > before.records[0].revision,
    "Second save did not update the vault",
  );
  console.log(
    "PASS duplicate detection, remembered category and updated total",
  );
  await button(stale, "Toggle larger text").click();
  await stale
    .getByRole("alert")
    .filter({ hasText: "Vault locked for safety" })
    .waitFor();
  assert.deepEqual(
    await stored(page),
    after,
    "Concurrent stale session overwrote newer data",
  );
  await stale.close();
  console.log("PASS second tab failed safely on a stale write");
  const guest = await open();
  await button(guest, "Continue privately").click();
  await onboarding(guest);
  await firstImport(guest, "Dining");
  assert.deepEqual(
    await stored(guest),
    after,
    "Guest session changed the vault",
  );
  await guest.close();
  page.on("dialog", (dialog) => dialog.accept());
  await button(page, "Lock vault").click();
  await button(page, "Unlock vault").waitFor();
  assert.equal(await button(page, "Insights").count(), 0);
  await page.close();
  const next = await open();
  await unlock(next);
  await total(next, "₹295.00");
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS guest isolation, manual lock, new-tab restore, no external requests",
  );
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
