import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const passphrase = randomUUID();
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const upload = async (page, amounts) => {
  let balance = 50000;
  const rows = amounts.map((amount, index) => {
    balance -= amount;
    return [
      date,
      "UPI/DR/" + (812201 + index) + "/Corner Basket/YESB/cornerbasket@demo",
      amount,
      "",
      balance,
    ].join(",");
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "fictional.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      ["Date,Narration,Withdrawal Amt.,Deposit Amt.,Balance", ...rows].join(
        "\n",
      ),
    ),
  });
};
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
const pass = (page) => page.getByLabel("Passphrase", { exact: true });
async function onboarding(page) {
  await page.locator(".onboard-personalize > button").click();
  for (let step = 1; step <= 4; step++) {
    await page.getByText("Step " + step + " of 4", { exact: true }).waitFor();
    await page.locator(".onboard-nav button").last().click();
  }
  await page.locator(".tour-card button").first().click();
  await button(page, "Import statement").waitFor();
}
async function total(page, amount) {
  await button(page, "Insights").click();
  await page
    .locator(".insights-summary small")
    .filter({ hasText: "Net Spend" })
    .getByText(amount, { exact: true })
    .first()
    .waitFor();
}
async function unlock(page) {
  await button(page, "Unlock vault").click();
  await pass(page).fill(passphrase);
  await button(page, "Unlock vault").click();
  await button(page, "Lock vault").waitFor();
}
export { passphrase, date, upload, button, pass, onboarding, total, unlock };
