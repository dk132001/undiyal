// Run with node app/vaultTransfer.browser.mjs and playwright-core available.
// All requests are fulfilled in memory. Chromium uses disposable contexts.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import ts from "typescript";
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ channel: "chrome" });
const scripts = new Map(["vault","vaultControl"].map(name => [
  "/" + name,
  ts.transpile(readFileSync(new URL(name + ".ts", import.meta.url), "utf8"), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext
  })
]));
scripts.set("/browser", "export async function restoreEngine(raw){if(raw)JSON.parse(raw);window.loaded=raw}");
async function profile() {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.origin !== "https://undiyal.invalid") return route.abort();
    if (u.pathname === "/") return route.fulfill({contentType:"text/html",body:"<title>Test</title>"});
    const body = scripts.get(u.pathname);
    return body ? route.fulfill({contentType:"text/javascript",body}) : route.abort();
  });
  const page = await context.newPage();
  await page.goto("https://undiyal.invalid");
  await page.evaluate(async()=>{
    window.v = await import("/vault");
    window.c = await import("/vaultControl");
    window.p = "test only fake passphrase";
    window.fixture = JSON.stringify({entries:[{merchant:"SyntheticShop",paise:1234}],rules:{SyntheticShop:"Flexible"}});
  });
  return page;
}
try {
  const source = await profile();
  const bytes = await source.evaluate(async()=>{
    await c.beginVault(p,true);
    c.memory.setItem("undiyal_payday","15");
    await c.commitLedger(fixture);
    let saved;
    HTMLAnchorElement.prototype.click = function(){saved=fetch(this.href).then(r=>r.arrayBuffer())};
    await c.downloadPersonalVault();
    return [...new Uint8Array(await saved)];
  });
  assert.ok(!Buffer.from(bytes).includes("SyntheticShop"));
  const target = await profile();
  const result = await target.evaluate(async bytes=>{
    const file = data=>new File([Uint8Array.from(data)],"sample.undiyal");
    for (const [input,pass] of [[bytes.slice(1),p],[bytes,p+"wrong"],[bytes.map((n,i)=>i===58?n^1:n),p]]) {
      try {await c.beginVault(pass,false,file(input));return "accepted invalid file"}catch{}
      if(await v.vaultExists())return "failed restore left a record";
    }
    await c.beginVault(p,false,file(bytes));
    if(loaded!==fixture||c.memory.getItem("undiyal_payday")!=="15")return "snapshot lost";
    return "ok";
  },bytes);
  assert.equal(result,"ok");
  await target.reload();
  assert.ok(await target.evaluate(async bytes=>{
    const c=await import("/vaultControl"), p="test only fake passphrase";
    try {await c.beginVault(p,false,new File([Uint8Array.from(bytes)],"again.undiyal"));return false}catch{}
    await c.beginVault(p,false);
    return JSON.parse(window.loaded).rules.SyntheticShop==="Flexible"&&c.memory.getItem("undiyal_payday")==="15";
  },bytes));
  console.log("PASS vault backup, tamper, wrong passphrase, restore, no overwrite, reload");
} finally {
  await browser.close();
}
