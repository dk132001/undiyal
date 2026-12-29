// Synthetic merchant-intelligence regression against a static build.
// Guest-only fresh Chromium context: no real data, key, external requests,
// uploads or desktop ledger. Run from a scratch copy of the app.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { server } from "./site.mjs";
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();

function syntheticRows(includeNewAlias) {
  let balance = 90000;
  const rows = [];
  const add = (ref, narration, amount) => {
    balance -= amount;
    rows.push([date, narration, amount, "", balance].join(","));
  };
  for (let i = 1; i <= 21; i++) {
    const amount = 60 + i * 5;
    const handle =
      i <= 7
        ? "cornerbasket@demo"
        : i <= 14
          ? "cornerbasket@ybl"
          : "paytm@paytm";
    add(
      812200 + i,
      `UPI/DR/${812200 + i}/Corner Basket/YESB/${handle}`,
      amount,
    );
  }
  add(
    812301,
    "UPI/DR/812301/Corner Basket Express/YESB/cornerbasketexpress@demo",
    11,
  );
  add(
    812302,
    "UPI/DR/812302/Corner Basket Express/YESB/cornerbasketexpress@demo",
    12,
  );
  add(812303, "UPI/DR/812303/Corner Stationery/YESB/cornerstationery@demo", 13);
  add(812304, "UPI/DR/812304/Corner Stationery/YESB/cornerstationery@demo", 14);
  if (includeNewAlias) {
    add(990001, "UPI/DR/990001/Corner Basket/YESB/cornerbasket@okaxis", 90);
  }
  return ["Date,Narration,Withdrawal Amt.,Deposit Amt.,Balance", ...rows].join(
    "\n",
  );
}

async function upload(page, csv) {
  await page.locator("input[type=file]").setInputFiles({
    name: "fictional-merchants.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
}
async function onboarding(page) {
  await page.locator(".onboard-personalize > button").click();
  for (let step = 1; step <= 4; step++) {
    await page.getByText("Step " + step + " of 4", { exact: true }).waitFor();
    await page.locator(".onboard-nav button").last().click();
  }
  await page.locator(".tour-card button").first().click();
  await button(page, "Import statement").waitFor();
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
  context.setDefaultTimeout(18000);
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
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await button(page, "Continue privately").click();
  await onboarding(page);

  await button(page, "Import statement").click();
  await upload(page, syntheticRows(false));
  const hub = page.locator(".merchantHub").last();
  await hub.waitFor();
  if (!(await hub.evaluate((el) => el.open)))
    await hub.locator(":scope > summary").click();
  const first = hub.locator(".merchantLine").first();
  const firstSummary = await first
    .locator(":scope > details > summary")
    .innerText();
  assert.match(firstSummary, /Corner Basket.*21 payments.*2,415\.00/is);
  const options = first.getByText("More options", { exact: true });
  if (await options.isVisible()) await options.click();
  const rationale = await first.locator(".merchantRationale").innerText();
  assert.match(rationale, /full normalized payee name|UPI ID/is);
  assert.equal(await hub.locator(".merchantLine").count(), 3);
  console.log("PASS normalized UPI aliases grouped first by highest value");
  if (!process.argv.includes("--production")) {
    await hub.locator(".rapidStart").click();
    const rapid = hub.getByRole("region", { name: "Rapid voice review" });
    assert.match(await rapid.innerText(), /Corner Basket.*21 payments/is);
    await rapid.getByLabel("Rapid review language").selectOption("ta");
    await rapid.getByLabel("Rapid review category").selectOption("Groceries");
    assert.match(await rapid.innerText(), /மளிகை/);
    await rapid.getByLabel("Rapid review language").selectOption("en");
    await rapid.getByRole("button", { name: "Undo last" }).click();
    assert.equal(await hub.locator("footer button").isDisabled(), true);
    await rapid.getByRole("button", { name: "Skip", exact: true }).click();
    assert.match(await rapid.innerText(), /1 \/ 3/);
    await rapid.getByRole("button", { name: "Review choices" }).click();
    // Returning from the queue mounts a fresh list with collapsed details.
    if (await options.isVisible()) await options.click();
    console.log(
      "PASS rapid review prioritization, Tamil, advance, undo and skip",
    );
  }
  if (!process.argv.includes("--production")) {
    const selector = hub.locator(".payees button");
    await selector.nth(1).click();
    assert.equal(await hub.locator(".merchantLine").count(), 1);
    assert.match(await first.innerText(), /Corner Basket/i);
    await selector.first().click();
    assert.equal(await hub.locator(".merchantLine").count(), 3);
    console.log("PASS focus one merchant and return to bulk review");
  }

  // Editable suggestion, custom category, voice control and Tamil/English
  // labels are all available on the highest-value group.
  const suggestion = first.locator('input[aria-label^="Edit suggestion"]');
  assert.equal(await suggestion.count(), 1);
  await suggestion.fill("Groceries");
  assert.equal(
    await first.locator(".merchantPick select").inputValue(),
    "Groceries",
  );
  await suggestion.fill("");
  assert.equal(await first.locator(".merchantPick select").inputValue(), "");
  const pickSelect = first.locator(".merchantPick select");
  await pickSelect.selectOption("__add__");
  const newCategory = first.locator(".newCategory");
  await newCategory.waitFor();
  await newCategory.getByLabel("Category name").fill("Festival Treats");
  await newCategory.getByRole("button", { name: "Save", exact: true }).click();
  await newCategory.waitFor({ state: "detached" });
  assert.equal(await pickSelect.inputValue(), "Festival Treats");
  await pickSelect.selectOption("");
  assert.equal(await pickSelect.inputValue(), "");
  const voice = first.locator(
    '.merchantPick button[aria-label^="Speak category"]',
  );
  assert.equal(await voice.count(), 1);
  assert.equal(await voice.isVisible(), true);
  console.log("PASS editable suggestion, custom category and voice control");

  // Save unresolved rows first so the saved-merchant flow and guest message
  // are exercised (the draft flow does not show the save message).
  await page.getByRole("button", { name: /^Save ₹/ }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /Saved for this session/i })
    .waitFor();
  await page
    .getByRole("button", { name: /^Save ₹/ })
    .waitFor({ state: "detached" });
  await hub.waitFor();
  if (!(await hub.evaluate((el) => el.open)))
    await hub.locator(":scope > summary").click();
  assert.equal(await hub.locator(".merchantLine").count(), 3);
  assert.match(
    await hub
      .locator(".merchantLine")
      .first()
      .locator(":scope > details > summary")
      .innerText(),
    /Corner Basket.*21 payments/is,
  );

  // Category language now follows the saved personal setup instead of an
  // always-visible selector inside the merchant hub.
  assert.equal(
    await hub.locator('select[aria-label="Category language"]').count(),
    0,
  );
  const openSetup = async () => {
    await page
      .getByRole("button", { name: "Tools", exact: true })
      .first()
      .click();
    const drawer = page.locator(".tools-drawer");
    await drawer.waitFor();
    await drawer
      .getByRole("tab", { name: "Personal setup", exact: true })
      .click();
    return drawer;
  };
  let drawer = await openSetup();
  await drawer.getByLabel("Talk to Undiyal language").selectOption("ta");
  await drawer.getByRole("button", { name: "Save setup", exact: true }).click();
  await drawer
    .getByRole("status")
    .filter({ hasText: "Personal setup saved." })
    .waitFor();
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "detached" });
  const setupPick = first.locator(".merchantPick select");
  const tamilLabel = await setupPick
    .locator('option[value="Groceries"]')
    .innerText();
  assert.ok(tamilLabel && tamilLabel !== "Groceries");
  drawer = await openSetup();
  await drawer.getByLabel("Talk to Undiyal language").selectOption("en");
  await drawer.getByRole("button", { name: "Save setup", exact: true }).click();
  await drawer
    .getByRole("status")
    .filter({ hasText: "Personal setup saved." })
    .waitFor();
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "detached" });
  assert.equal(
    await setupPick.locator('option[value="Groceries"]').innerText(),
    "Groceries",
  );
  console.log("PASS category language follows saved personal setup");

  // Skip then restore the highest-value group.
  const skip = first.getByRole("button", { name: /^Skip$/ }).first();
  await skip.click();
  await page.getByLabel(/Show skipped/).check();
  assert.equal(
    await hub
      .locator(".merchantLine")
      .first()
      .locator(":scope > details > summary")
      .count(),
    1,
  );
  await hub
    .locator(".merchantLine")
    .first()
    .getByRole("button", { name: /Restore/ })
    .click();
  console.log("PASS skip and restore highest-value group");

  // Apply one exception: leave one of 21 payments unresolved.
  const group = hub.locator(".merchantLine").first();
  await group.locator(":scope > details > summary").click();
  const boxes = group.locator(".merchantException input[type=checkbox]");
  await boxes.last().waitFor();
  assert.equal(await boxes.count(), 21);
  await boxes.last().uncheck();
  const groupOptions = group.getByText("More options", { exact: true });
  if (await groupOptions.isVisible()) await groupOptions.click();
  await group.locator('input[aria-label^="Edit suggestion"]').fill("Groceries");
  assert.equal(
    await group.locator(".merchantPick select").inputValue(),
    "Groceries",
  );
  await hub.locator("footer button").first().click();
  await page
    .getByRole("status")
    .filter({ hasText: /for this tab/i })
    .waitFor();
  const guestMessage = await page
    .getByRole("status")
    .filter({ hasText: /for this tab/i })
    .innerText();
  assert.match(guestMessage, /for this tab/i);
  assert.match(guestMessage, /Reload clears it/i);
  assert.doesNotMatch(guestMessage, /future imports|Saved \d+ merchant/i);
  assert.match(
    await hub
      .locator(".merchantLine")
      .first()
      .locator(":scope > details > summary")
      .innerText(),
    /Corner Basket.*1 payments/is,
  );
  assert.equal(await hub.locator(".merchantLine").count(), 3);
  console.log("PASS guest message is truthful and exception stays unresolved");

  // Undo restores all 21 rows and removes the saved rule effect.
  await page.getByRole("button", { name: /Undo merchant change/i }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /undone/i })
    .waitFor();
  assert.match(
    await hub
      .locator(".merchantLine")
      .first()
      .locator(":scope > details > summary")
      .innerText(),
    /Corner Basket.*21 payments/is,
  );
  console.log("PASS merchant undo restores rows");

  // Re-apply to all 21, then verify reimport skips duplicates and applies the
  // saved rule to a new alias in this tab.
  const again = hub.locator(".merchantLine").first();
  await again.locator(".merchantPick select").selectOption("Groceries");
  await hub.locator("footer button").first().click();
  await page
    .getByRole("status")
    .filter({ hasText: /for this tab/i })
    .waitFor();
  assert.equal(await hub.locator(".merchantLine").count(), 2);

  await page.keyboard.press("Control+k");
  await button(page, "Import CSV/PDF").click();
  await upload(page, syntheticRows(true));
  await page.getByRole("button", { name: /Skip 25 duplicates/ }).click();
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
  await page.getByRole("button", { name: /^Save ₹/ }).click();
  await page
    .getByRole("button", { name: /^Save ₹/ })
    .waitFor({ state: "detached" });

  // Reload clears the guest session: rules do not survive.
  const privateCount = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
  ]);
  assert.deepEqual(privateCount, [0, 0, 0]);
  await page.reload();
  await button(page, "Continue privately").click();
  await page.locator(".onboard-welcome").waitFor();
  assert.equal(await page.getByRole("button", { name: /^Save ₹/ }).count(), 0);
  console.log("PASS reimport, new alias rule and guest reload clears state");
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  console.log("MERCHANT_REVIEW_OK");
} catch (e) {
  console.error("MERCHANT_REVIEW_FAIL", e?.message || e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
