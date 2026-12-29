import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync } from "node:fs";
const live = process.argv.includes("--live");
const suites = live
  ? {
      guest: ["tests/consumer-experience.mjs", "--production"],
      merchant: ["tests/merchant-review.mjs", "--production"],
    }
  : {
      ...(process.argv.includes("--build")
        ? { build: ["node_modules/next/dist/bin/next", "build", "--webpack"] }
        : {}),
      unit: [
        "--test",
        ...readdirSync("app")
          .filter((x) => x.endsWith(".test.ts"))
          .map((x) => "app/" + x),
        "merchant-keywords.test.mjs",
        "test-gateway.mjs",
        "test-quota.mjs",
      ],
      pdf: ["tests/pdf.mjs"],
      backup: ["app/vaultTransfer.browser.mjs"],
      guest: ["tests/consumer-experience.mjs"],
      merchant: ["tests/merchant-review.mjs"],
      vault: ["tests/vault.mjs"],
      english: ["tests/voice.mjs"],
      tamil: ["tests/voice.mjs", "--ta"],
    };
mkdirSync("test-results", { recursive: true });
const report = { time: new Date().toISOString(), live, results: [] };
for (const [suite, args] of Object.entries(suites)) {
  const start = Date.now();
  const run = spawnSync(process.execPath, args, {
    encoding: "utf8",
    timeout: 240000,
    env: {
      ...process.env,
      NEXT_PUBLIC_HOSTED_AI: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  const passed = run.status === 0;
  const row = {
    suite,
    passed,
    ms: Date.now() - start,
    checks: run.stdout?.match(/(?:# |ℹ )pass (\d+)/)?.[1],
  };
  report.results.push(row);
  console.log(row);
  writeFileSync(
    "test-results/" + (live ? "live" : "local") + ".json",
    JSON.stringify(report, null, 2),
  );
  if (!passed) {
    process.exitCode = 1;
    console.error(
      run.error?.message || run.stderr?.slice(-850) || run.stdout?.slice(-850),
    );
    if (suite === "build") break;
  }
}
