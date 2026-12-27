// Made by Farbod Yekta.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const scope = {};
scope.globalThis = scope;
vm.runInNewContext(readFileSync(new URL("../web/license-core.js", import.meta.url), "utf8"), scope);
const License = scope.ClayFolksLicense;

test("accepts this app's keys and All-Access keys only", () => {
  const ok = (key) => License.validate(key, "json-tree-inspector").ok;
  assert.equal(ok(License.buildKey("JTI", "ABCDEFGH")), true);
  assert.equal(ok(License.buildKey("ALL", "ABCDEFGH")), true);
  assert.equal(ok(License.buildKey("DSA", "ABCDEFGH")), false);
  for (const key of ["", "CF-JTI-AAAA-BBBB-CCCC", "nonsense"]) assert.equal(ok(key), false);
});
