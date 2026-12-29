import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { server } from "./site.mjs";
import { button, onboarding, date, total } from "./fixtures.mjs";

// Minimal text PDF with separate positioned cells, exercising PDF.js in the browser.
function statement() {
  const d = date.replaceAll("/", "-");
  const rows = [
    ["DATE", "MODE**", "PARTICULARS", "DEPOSITS", "WITHDRAWALS", "BALANCE"],
    [d, "", "B/F", "", "", "2,000.00"],
    [d, "UPI", "Swiggy", "", "500.00", "1,500.00"],
    [d, "UPI", "Swiggy", "", "450.00", "1,050.00"],
  ];
  const stream = rows
    .flatMap((row, i) =>
      row.map((s, j) =>
        s
          ? "BT /F1 8 Tf " +
            [27, 76, 158, 387, 455, 546][j] +
            " " +
            (760 - i * 20) +
            " Td (" +
            s +
            ") Tj ET\n"
          : "",
      ),
    )
    .join("");
  const objects = [
    "/Type /Catalog /Pages 2 0 R",
    "/Type /Pages /Kids [3 0 R] /Count 1",
    "/Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R",
    "/Type /Font /Subtype /Type1 /BaseFont /Helvetica",
    "/Length " + stream.length + " >>\nstream\n" + stream + "endstream",
  ];
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n<< " + o + (i === 4 ? "" : " >>") + "\nendobj\n";
  });
  return Buffer.from(
    pdf +
      xref +
      "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
      pdf.length +
      "\n%%EOF",
  );
}
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = "http://127.0.0.1:" + server.address().port + "/undiyal/";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    colorScheme: "dark",
    viewport: { width: 390, height: 844 },
  });
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.name));
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && req.url().startsWith(url))
      return route.continue();
    failures.push(req.method());
    return route.abort();
  });
  await page.goto(url);
  await button(page, "Continue privately").click();
  await onboarding(page);
  await button(page, "Import statement").click();
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "synthetic.pdf",
      mimeType: "application/pdf",
      buffer: statement(),
    });
  await page.getByText("Balance check: verified", { exact: true }).waitFor();
  await page.getByRole("button", { name: /^Save ₹950/ }).click();
  await total(page, "₹950.00");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
