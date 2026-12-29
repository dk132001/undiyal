// Phase 3 consumer-experience regression against a static build.
// Guest-only fresh Chromium contexts: synthetic data, no network, no vault.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { server } from "./site.mjs";

const blocked = [];
const errors = [];
let browser;

const CLUTTER = /hackathon|judge|105b|saaras|bulbul|sarvam-105b/i;

async function openGuest(context, url, viewport) {
  const page = await context.newPage();
  if (viewport) await page.setViewportSize(viewport);
  await page.goto(url, { waitUntil: "networkidle" });
  await button(page, "Continue privately").click();
  await page.locator(".onboard-welcome").waitFor();
  return page;
}
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();

async function assertNoOverflow(page, label, selectors = []) {
  const result = await page.evaluate((selectors) => {
    const width = window.innerWidth;
    const bad = [];
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const box = el.getBoundingClientRect();
        if (box.width === 0) continue;
        if (box.left < -1 || box.right > width + 1)
          bad.push(
            `${selector}:${Math.round(box.left)}..${Math.round(box.right)}`,
          );
      }
    }
    return { overflow: document.documentElement.scrollWidth - width, bad };
  }, selectors);
  assert.ok(
    result.overflow <= 1,
    `${label}: horizontal overflow ${result.overflow}px`,
  );
  assert.deepEqual(result.bad, [], `${label}: elements outside viewport`);
}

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
    page.on("pageerror", (err) => errors.push(err.name + ": " + err.message)),
  );
  await context.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && req.url().startsWith(url))
      return route.continue();
    blocked.push(req.method() + " " + req.url());
    return route.abort();
  });

  // ── 1. Welcome leads with actions, skip, manual add, summary, tools ──
  {
    const page = await openGuest(context, url);
    const welcome = page.locator(".onboard-welcome");
    const welcomeText = await welcome.innerText();
    assert.doesNotMatch(
      welcomeText,
      /hackathon|judge|105b|saaras|bulbul|sarvam/i,
    );
    const actions = await welcome
      .locator(".onboard-lead-actions button")
      .allInnerTexts();
    assert.deepEqual(
      actions.map((s) => s.replace(/\s+/g, " ").trim()),
      [
        "Import statement",
        "Add an expense",
        "Try fictional example",
        "Skip setup for now",
      ],
    );
    await page.waitForFunction(() =>
      document.activeElement?.textContent?.includes("Import statement"),
    );
    await page.keyboard.press("Tab");
    assert.match(
      await page.evaluate(() => document.activeElement?.textContent || ""),
      /Add an expense/,
    );
    await page.keyboard.press("Shift+Tab");
    assert.match(
      await page.evaluate(() => document.activeElement?.textContent || ""),
      /Import statement/,
    );
    assert.equal(
      await page.locator(".onboard-lang-select select option").count(),
      6,
      "welcome language selector stays compact",
    );
    assert.equal(
      await button(page, "Personalize income, accounts & language").count(),
      1,
    );

    await button(page, "Skip setup for now").click();
    await page.locator(".empty-home").waitFor();
    const emptyText = await page.locator(".empty-home").innerText();
    assert.match(emptyText, /Import statement/);
    assert.match(emptyText, /Add an expense/);
    assert.match(emptyText, /Try fictional example/);
    assert.match(emptyText, /Personal Vault/);
    assert.equal(
      await page.locator(".moneyLab").count(),
      0,
      "learning tools are off home",
    );

    // Tools drawer hosts the savings tools under their own tab.
    await page
      .getByRole("button", { name: "Tools", exact: true })
      .first()
      .click();
    await page.locator(".tools-drawer").waitFor();
    await page.getByRole("tab", { name: "Savings tools", exact: true }).click();
    await page.locator(".tools-drawer .moneyLab").waitFor();
    assert.equal(
      await page
        .getByRole("tab", { name: "Savings tools", exact: true })
        .getAttribute("aria-selected"),
      "true",
    );
    await page.keyboard.press("Escape");
    await page.locator(".tools-drawer").waitFor({ state: "detached" });

    // Manual quick add from the empty home.
    await page
      .locator(".empty-home")
      .getByRole("button", { name: "Add an expense", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Quick Add Expense" });
    await dialog.waitFor();
    await dialog.evaluate(async (el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    await dialog.locator('input[placeholder="Amount (₹)"]').fill("250");
    await dialog
      .locator('input[placeholder="Merchant / Item (e.g. Chai)"]')
      .fill("Chai");
    await dialog
      .getByRole("button", { name: "Save Expense", exact: true })
      .click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "Overview", exact: true })
      .first()
      .click();
    await page.locator(".home-summary").waitFor();
    assert.equal(
      (await page.locator(".home-summary .hero-figure").innerText()).trim(),
      "₹250.00",
    );
    assert.match(
      await page.locator(".home-summary-budget").innerText(),
      /Set limit/,
    );
    assert.match(
      await page.locator(".home-summary").innerText(),
      /This month at a glance/,
    );
    assert.match(
      await page.locator(".home-summary").innerText(),
      /Confirmed spending|Total spending/,
    );
    assert.equal(await page.locator(".moneyLab").count(), 0);
    assert.equal(await page.locator(".actionable-insight-action").count(), 1);
    assert.match(
      await page.locator(".actionable-insight-title").innerText(),
      /Dining is your top category/,
    );

    const planner = page.locator(".payday");
    await planner.getByText("Plan my spending").click();
    const savePlan = planner.getByText("Save plan");
    assert.ok(await savePlan.isDisabled());
    await planner.getByLabel("Payday (1").fill("1");
    await planner.getByLabel("Income this cycle").fill("25,000");
    await planner.getByLabel("Savings to protect").fill("5,000");
    await savePlan.click();
    assert.match(await planner.innerText(), /19,750.00 left/);
    await planner.getByText("Can I afford a purchase?").click();
    await planner.getByLabel("Purchase price").fill("1,000");
    assert.match(await planner.innerText(), /18,750.00/);
    await planner.getByText("Edit plan").click();
    await planner.getByLabel("Pay schedule").selectOption("irregular");
    assert.ok(await savePlan.isDisabled());
    await planner.getByText("Cancel").click();
    assert.match(await planner.innerText(), /19,750.00 left/);
    await assertNoOverflow(page, "payday card", [".payday"]);
    console.log(
      "PASS payday forecast, purchase, Indian commas, missing dates and cancel",
    );

    // One actionable insight drills into the matching transactions.
    await page.locator(".actionable-insight-action").click();
    await page.locator('[data-tour="review"]').waitFor();
    assert.equal(
      await page.getByLabel("Filter category").inputValue(),
      "Dining",
    );
    assert.match(await page.locator("body").innerText(), /Chai/);
    await page
      .getByRole("button", { name: "Overview", exact: true })
      .first()
      .click();
    await page.locator(".home-summary").waitFor();

    // Keyboard-operable summary breakdown.
    const summary = page.locator(".home-summary-details");
    await summary.locator(":scope > summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await summary.evaluate((el) => el.open), true);
    const breakdown = await summary.innerText();
    assert.match(breakdown, /All withdrawals/);
    assert.match(breakdown, /₹250\.00/);

    // Summary budget shortcut opens the budgets tab.
    await page
      .locator(".home-summary-budget")
      .getByRole("button", { name: "Set limit", exact: true })
      .click();
    await page.locator(".tools-drawer").waitFor();
    assert.equal(
      await page
        .getByRole("tab", { name: /^Budgets/ })
        .getAttribute("aria-selected"),
      "true",
    );
    await page.keyboard.press("Escape");
    await page.locator(".tools-drawer").waitFor({ state: "detached" });

    // Upcoming payments live on the home overview and save synthetic bills.
    const upcoming = page.locator(".home-upcoming");
    await upcoming.waitFor();
    assert.match(await upcoming.innerText(), /Upcoming payments/);
    assert.match(await upcoming.innerText(), /No upcoming bills scheduled/);
    await upcoming.getByRole("button", { name: "Add a bill" }).click();
    await upcoming.getByLabel("Bill title").fill("Broadband");
    await upcoming.getByLabel("Bill amount in rupees").fill("799");
    await upcoming.getByLabel("Due date").fill("2026-12-30");
    await upcoming.getByRole("button", { name: "Add recurring bill" }).click();
    await upcoming.getByText("Broadband", { exact: true }).waitFor();
    assert.match(await upcoming.innerText(), /Unpaid: ₹799\.00/);
    await upcoming
      .getByRole("button", { name: "Mark Paid", exact: true })
      .click();
    await upcoming.getByRole("button", { name: "Paid", exact: true }).waitFor();
    assert.match(await upcoming.innerText(), /Unpaid: ₹0\.00/);
    assert.doesNotMatch(await page.locator(".bento-main").innerText(), CLUTTER);
    await assertNoOverflow(page, "manual home desktop", [
      ".home-summary",
      ".actionable-insight",
      ".home-upcoming",
    ]);
    await page.close();
    console.log(
      "PASS welcome, skip, manual add, summary drill-down, keyboard, upcoming, learning drawer",
    );
  }

  // ── 2. Optional fictional example, explicit consent and no clutter ──
  {
    const page = await openGuest(context, url);
    await button(page, "Try fictional example").click();
    await page.locator(".example-banner").waitFor();
    await page.locator(".home-summary").waitFor();
    const mainText = await page.locator(".bento-main").innerText();
    assert.match(mainText, /Fictional example/i);
    assert.match(mainText, /One shop, 21 payments/);
    assert.doesNotMatch(mainText, CLUTTER);
    assert.equal(
      await page.locator(".home-summary .hero-figure").innerText(),
      "₹2,415.00",
    );
    assert.match(
      await page.locator(".home-summary-budget").innerText(),
      /₹15,085\.00/,
    );
    assert.equal(await page.locator(".actionable-insight-action").count(), 1);
    assert.equal(await page.locator(".home-upcoming").count(), 1);
    assert.equal(await page.locator(".moneyLab").count(), 0);
    assert.match(
      await page.locator(".home-upcoming").innerText(),
      /Upcoming payments/,
    );
    const storage = await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]);
    assert.deepEqual(
      storage,
      [0, 0, 0],
      "guest example must not persist storage",
    );

    // Summary drill-down opens transactions.
    const summaryBox = page.locator(".home-summary");
    await summaryBox
      .getByRole("button", { name: "View transactions", exact: true })
      .click();
    await page.locator('[data-tour="review"]').waitFor();
    assert.match(await page.locator("body").innerText(), /Corner Basket/);

    // Insight action opens insights; consent stays explicit and opt-in.
    await page
      .getByRole("button", { name: "Overview", exact: true })
      .first()
      .click();
    await page.locator(".home-summary").waitFor();
    await page.locator(".actionable-insight-action").click();
    await page.locator(".home-summary").waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "Insights", exact: true })
      .first()
      .click();
    const insightsCard = page.locator(".insights-card");
    await insightsCard.waitFor();
    const insightsText = await insightsCard.innerText();
    assert.match(insightsText, /Offline|AI-assisted/);
    assert.doesNotMatch(insightsText, /105b|saaras|bulbul/i);
    const consent = insightsCard.locator(
      ".insights-consent-bar input[type=checkbox]",
    );
    assert.equal(
      await consent.isChecked(),
      false,
      "AI explanation consent must be opt-in",
    );
    assert.match(
      await insightsCard.locator(".insights-consent-bar").innerText(),
      /with Sarvam AI to\s+generate this explanation/,
    );
    assert.equal(
      await page.locator(".moneyLab").count(),
      0,
      "learning tools stay out of insights",
    );
    await page.close();
    console.log(
      "PASS fictional example, no clutter, drill-down, explicit AI consent, no storage",
    );
  }

  // ── 3. Tamil text, 390px mobile and keyboard focus ──
  {
    const page = await openGuest(context, url, { width: 390, height: 844 });
    const welcome = page.locator(".onboard-welcome");
    await assertNoOverflow(page, "welcome 390px", [
      ".onboard-welcome",
      ".onboard-lead-actions",
      ".onboard-example",
    ]);
    await page.waitForFunction(() =>
      document.activeElement?.textContent?.includes("Import statement"),
    );
    await page.keyboard.press("Tab");
    assert.match(
      await page.evaluate(() => document.activeElement?.textContent || ""),
      /Add an expense/,
    );
    await page.keyboard.press("Shift+Tab");
    assert.match(
      await page.evaluate(() => document.activeElement?.textContent || ""),
      /Import statement/,
    );

    await page.locator(".onboard-lang-select select").selectOption("ta");
    await page
      .getByRole("heading", { name: "உங்கள் பணத்துடன் தொடங்குங்கள்", exact: true })
      .waitFor();
    const tamilActions = await page
      .locator(".onboard-lead-actions button")
      .allInnerTexts();
    assert.deepEqual(
      tamilActions.map((s) => s.replace(/\s+/g, " ").trim()),
      [
        "அறிக்கையை இறக்குமதி செய்",
        "ஒரு செலவைச் சேர்",
        "கற்பனை உதாரணத்தை முயற்சி",
        "இப்போதைக்கு அமைப்பைத் தவிர்",
      ],
    );
    assert.doesNotMatch(
      await welcome.innerText(),
      /hackathon|judge|105b|saaras|bulbul/i,
    );
    await assertNoOverflow(page, "Tamil welcome 390px", [
      ".onboard-welcome",
      ".onboard-lead-actions",
      ".onboard-welcome-footer",
    ]);

    // Optional Tamil example loads the localized home numbers.
    await page.locator(".onboard-example > button").click();
    await page.locator(".home-summary").waitFor();
    await page.locator(".example-banner").waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.lang),
      "ta",
    );
    assert.equal(
      (await page.locator("#home-summary-title").innerText()).trim(),
      "இந்த மாதம் ஒரு பார்வையில்",
    );
    assert.equal(
      (await page.locator(".home-summary .hero-figure").innerText()).trim(),
      "₹2,415.00",
    );
    assert.match(
      await page.locator(".home-summary-budget").innerText(),
      /₹15,085\.00/,
    );
    assert.match(
      await page.locator(".actionable-insight-title").innerText(),
      /[\u0B80-\u0BFF]/,
    );
    assert.match(
      await page.locator(".actionable-insight-action").innerText(),
      /[\u0B80-\u0BFF]/,
    );
    assert.equal(
      (
        await page.locator(".home-upcoming .bento-card-title").innerText()
      ).trim(),
      "வரவிருக்கும் கட்டணங்கள்",
    );
    assert.match(
      await page.locator(".example-banner").innerText(),
      /கற்பனை உதாரணம்/,
    );
    assert.equal(await page.locator(".moneyLab").count(), 0);
    const mainText = await page.locator(".bento-main").innerText();
    assert.doesNotMatch(
      mainText,
      /hackathon|judge|105b|saaras|bulbul|sarvam-105b/i,
    );
    const fontSize = await page
      .locator(".home-summary .hero-figure")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(
      fontSize >= 28,
      `summary figure too small on mobile: ${fontSize}px`,
    );
    await assertNoOverflow(page, "Tamil example home 390px", [
      ".example-banner",
      ".home-top-grid",
      ".home-summary",
      ".actionable-insight",
      ".home-upcoming",
      ".bento-grid-12",
    ]);

    // Breakdown remains keyboard operable and readable in Tamil on mobile.
    const detail = page.locator(".home-summary-details");
    assert.match(
      await detail.locator(":scope > summary").innerText(),
      /இது எப்படிக் கூடுகிறது/,
    );
    await detail.locator(":scope > summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await detail.evaluate((el) => el.open), true);
    assert.match(await detail.innerText(), /அனைத்து பற்றுகள்/);
    await assertNoOverflow(page, "Tamil example breakdown 390px", [
      ".home-summary",
      ".home-summary-details",
    ]);
    await page.close();
    console.log("PASS Tamil welcome/home, 390px mobile, keyboard focus");
  }

  assert.deepEqual(errors, [], "uncaught page errors");
  assert.deepEqual(blocked, [], "unexpected external requests");
  console.log("CONSUMER_EXPERIENCE_OK");
} catch (e) {
  console.error("CONSUMER_EXPERIENCE_FAIL", e?.stack || e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
