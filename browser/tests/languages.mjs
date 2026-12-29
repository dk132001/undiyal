import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright-core";
import { server } from "./site.mjs";
import { UI_LANGS, EXTRA_TALK_LANGS } from "../app/i18n.ts";
assert.deepEqual(
  [...UI_LANGS, ...EXTRA_TALK_LANGS].map((x) => x.code).sort(),
  "bn en gu hi kn ml mr od pa ta te".split(" "),
);
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = "http://127.0.0.1:" + server.address().port + "/undiyal/";
try {
  for (const engine of [chromium, firefox, webkit]) {
    const b = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      for (const width of [390, 1440]) {
        const p = await b.newPage({
          serviceWorkers: "block",
          hasTouch: width === 390,
          viewport: { width, height: 900 },
          colorScheme: width === 390 ? "dark" : "light",
        });
        p.setDefaultTimeout(15000);
        const errors = [];
        p.on("pageerror", (e) => errors.push(e.name));
        await p.route("**/*", (r) => {
          if (
            r.request().method() === "GET" &&
            r.request().url().startsWith(url)
          )
            return r.continue();
          errors.push("outbound");
          return r.abort();
        });
        await p.goto(url);
        await p.getByRole("button", { name: "Continue privately" }).click();
        const titles = new Set();
        for (const { code } of UI_LANGS) {
          await p.locator(".onboard-lang-select select").selectOption(code);
          assert.equal(
            await p.locator(".onboard-lang-select select").inputValue(),
            code,
          );
          titles.add(await p.locator("#onboard-title").innerText());
          assert(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            engine.name() + " " + width + " " + code,
          );
        }
        assert.equal(titles.size, 6);
        await p.locator(".onboard-lang-select select").selectOption("en");
        await p.locator(".onboard-personalize > button").click();
        await p.locator(".onboard-extra summary").click();
        for (const { label } of EXTRA_TALK_LANGS) {
          const button = p
            .locator(".onboard-extra")
            .getByRole("button", { name: label, exact: true });
          await button.click();
          await p
            .locator(".onboard-extra small")
            .filter({ hasText: label })
            .waitFor();
          assert.equal(await button.getAttribute("aria-pressed"), "true");
        }
        await p.reload();
        await p.getByRole("button", { name: "Continue privately" }).click();
        await p.getByRole("button", { name: "Try fictional example" }).click();
        await p.locator(".example-banner").waitFor();
        await p.locator(".home-summary-details summary").first().click();
        assert(
          await p
            .locator(".home-summary-details")
            .first()
            .evaluate((e) => e.open),
        );
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, "PASS");
        await p.close();
      }
    } finally {
      await b.close();
    }
  }
} finally {
  server.close();
  server.closeAllConnections();
}
