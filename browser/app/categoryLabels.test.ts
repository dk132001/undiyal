import test from "node:test";
import assert from "node:assert/strict";
import {categoryKeys,labels,languages,localized,spokenLabel} from "./categoryLabels.ts";

test("all review labels cover eleven languages",()=>{
 assert.equal(languages.length,11);
 for(const row of Object.values(labels)) {
  assert.equal(row.length,languages.length);
  assert.ok(row.every(x=>x.trim().length));
 }
});
test("category labels round-trip without changing a custom name",()=>{
 for (const lang of languages) {
  for (const key of categoryKeys) assert.equal(spokenLabel(localized(lang,key)),key);
  assert.equal(localized(lang,"Family project"),"Family project");
 }
});
