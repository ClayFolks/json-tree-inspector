// Made by Farbod Yekta.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { server } from "../api/server.js";

let base;
before(async () => { await new Promise((r) => server.listen(0, r)); base = "http://localhost:" + server.address().port; });
after(() => { server.close(); server.closeAllConnections(); });
const post = async (path, body) => { const r = await fetch(base + path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };

test("each endpoint answers", async () => {
  assert.equal((await fetch(base + "/api/health")).status, 200);
  const data = { rows: [{ id: 1 }, { id: 2 }] };
  assert.equal((await post("/api/inspect", { data }))[1].tables[0].path, "$.rows");
  assert.deepEqual((await post("/api/query", { data, path: "$.rows[?(@.id > 1)]" }))[1], [{ path: "$.rows[1]", value: { id: 2 } }]);
  const [, d] = await post("/api/diff", { before: data, after: { rows: [{ id: 2 }] }, arrayKey: "id" });
  assert.equal(d.changes[0].path, "$.rows[id=1]");
  assert.equal(d.patch.length, 2);
  const [, schema] = await post("/api/schema", { data });
  assert.equal((await post("/api/validate", { data, schema }))[1].valid, true);
  assert.equal((await post("/api/validate", { data: {}, schema }))[1].valid, false);
  assert.match((await post("/api/types", { data, language: "go" }))[1].code, /type ApiResponse struct/);
});
test("bad input is refused", async () => {
  assert.equal((await post("/api/diff", {}))[0], 400);
  assert.equal((await post("/api/query", { data: 1, path: "nope" }))[0], 400);
  assert.equal((await post("/api/types", { data: 1, language: "cobol" }))[0], 400);
  assert.match((await post("/api/schema", "{oops"))[1].error, /line 1, column 2/);
  assert.equal((await post("/api/schema", "[]"))[0], 400);
  assert.equal((await fetch(base + "/api/diff")).status, 405);
  assert.equal((await fetch(base + "/api/none")).status, 404);
});
test("web app is served without leaving its folder", async () => {
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/..%2fpackage.json")).status, 404);
});
