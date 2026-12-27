// Made by Farbod Yekta.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as core from "../web/core.js";

const { samples } = JSON.parse(readFileSync(new URL("../data/samples.json", import.meta.url), "utf8"));
const [v1, v2] = samples.map((s) => core.parse(s.text).value);

/** Applies an RFC 6902 patch, to prove that jsonPatch really leads from one document to the other. */
function apply(doc, patch) {
  let root = structuredClone(doc);
  for (const { op, path, value } of patch) {
    const keys = path.split("/").slice(1).map((k) => k.replace(/~1/g, "/").replace(/~0/g, "~"));
    const last = keys.pop();
    if (last === undefined) { root = value; continue; }
    const at = keys.reduce((v, k) => v[k], root);
    if (Array.isArray(at)) at.splice(Number(last), op === "add" ? 0 : 1, ...(op === "remove" ? [] : [value]));
    else if (op === "remove") delete at[last];
    else at[last] = value;
  }
  return root;
}

test("parser agrees with JSON.parse", () => {
  for (const s of ["{}", "[]", " [1, -0.5e+2, \"a\\u00e9\\n\", true, null] ", '{"a":{"b":[{}]}}', "0", '"x"', ...samples.map((x) => x.text)]) assert.deepEqual(core.parse(s).value, JSON.parse(s));
});
test("parser rejects invalid JSON at the right place", () => {
  for (const s of ["", "{", "[1,]", '{"a":1,}', "{a:1}", "01", "1 2", "nul", '"\n"', '"\\x"', "+1", "1.", "['a']", '{"a" 1}', "NaN", "1e999"]) assert.throws(() => core.parse(s), core.JsonError, s);
  assert.throws(() => core.parse('{\n  "a": 1,\n  oops\n}'), { line: 3, column: 3 });
  assert.throws(() => core.parse("[".repeat(5000)), /Nested deeper/);
});
test("parser warns about repeated keys and unsafe integers", () => {
  const { value, warnings } = core.parse('{"a":1,"a":2,"id":9007199254740993}');
  assert.equal(value.a, 2);
  assert.deepEqual(warnings.map((w) => [w.kind, w.raw]), [["duplicate-key", undefined], ["unsafe-integer", "9007199254740993"]]);
});
test("a __proto__ key is plain data", () => {
  const { value } = core.parse('{"__proto__":{"x":1}}');
  assert.equal(value.x, undefined);
  assert.deepEqual(Object.keys(value), ["__proto__"]);
});
test("formatting keeps long numbers and matches JSON.stringify", () => {
  assert.equal(core.formatText(JSON.stringify(v1)), JSON.stringify(v1, null, 2));
  assert.equal(core.formatText(JSON.stringify(v1, null, 4), 0), JSON.stringify(v1));
  assert.equal(core.formatText('{ "id" : 9007199254740993 }', 0), '{"id":9007199254740993}');
  assert.equal(core.formatText('["a, {b}: \\" ]"]', 0), '["a, {b}: \\" ]"]');
});
test("paths", () => {
  const p = ["a", 0, "x y", "b/c~d"];
  assert.equal(core.pathText(p), '$.a[0]["x y"]["b/c~d"]');
  assert.equal(core.pointer(p), "/a/0/x y/b~1c~0d");
  assert.equal(core.accessor(["a", 0]), "data.a[0]");
});
test("search by key, value and regex", () => {
  assert.equal(core.search(v1, "tracking", { scope: "keys" }).length, v1.data.filter((o) => o.tracking).length);
  assert.ok(core.search(v1, "harper").length > 0);
  assert.equal(core.search(v1, "^410[12]$", { regex: true }).length, 2);
  assert.throws(() => core.search(v1, "(", { regex: true }));
});
test("JSONPath", () => {
  const q = (p) => core.query(v1, p).map((r) => r.value);
  assert.deepEqual(q("$.data[0].id"), [4101]);
  assert.deepEqual(q("$.data[-1:].id"), [4124]);
  assert.deepEqual(q("$['data'][0:4:2]['id']"), [4101, 4103]);
  assert.deepEqual(q("$.data[1,2].id"), [4102, 4103]);
  assert.deepEqual(q("$.data[::-1].id")[0], 4124);
  assert.equal(q("$..sku").length, v1.data.reduce((n, o) => n + o.items.length, 0));
  assert.deepEqual(q("$.data[?(@.status == 'shipped' && @.subtotal > 200)].id"), v1.data.filter((o) => o.status === "shipped" && o.subtotal > 200).map((o) => o.id));
  assert.deepEqual(q("$.data[?(!@.tracking || @.gift == true)].id"), v1.data.filter((o) => !o.tracking || o.gift).map((o) => o.id));
  assert.deepEqual(q("$.data[?(@.items.length > 2)].id"), v1.data.filter((o) => o.items.length > 2).map((o) => o.id));
  assert.deepEqual(q("$.data[?(@.discount_code == null)].id"), v1.data.filter((o) => o.discount_code === null).map((o) => o.id));
  assert.deepEqual(q("$"), [v1]);
  for (const bad of ["data", "$.", "$[", "$.data[?(@.a ==)]", "$.a b", "$['a"]) assert.throws(() => core.query(v1, bad), bad);
});
test("diff finds the release changes", () => {
  const changes = core.diff(v1, v2, { arrayKey: "id", ignore: ["request_id", "next", "currency"] });
  const text = changes.map((c) => c.op + " " + core.pathText(c.path));
  assert.deepEqual(text, ["changed $.total", "changed $.data[id=4102].customer.address.city", "changed $.data[id=4103].tracking.carrier", "changed $.data[id=4105].subtotal", "removed $.data[id=4107].discount_code", "changed $.data[id=4110].items[0].quantity", "removed $.data[id=4113]", "added $.data[id=4125]"]);
  assert.equal(changes[3].typeChanged, true);
  assert.deepEqual(core.diff(v1, v1), []);
});
test("JSON Patch turns one document into the other", () => {
  for (const [a, b] of [[v1, v2], [v2, v1], [[1, 2, 3, 4], [1]], [{ "a/b": 1, "~": 2 }, { "~": 3, n: null }], [[], {}], [1, 2]]) assert.deepEqual(apply(a, core.jsonPatch(a, b)), b);
});
test("schema inference and validation", () => {
  const schema = core.inferSchema(v1, { enums: true });
  const order = schema.properties.data.items;
  assert.equal(order.properties.reference.format, "uuid");
  assert.equal(order.properties.placed_at.format, "date-time");
  assert.deepEqual(order.properties.status.enum, ["delivered", "paid", "refunded", "shipped"]);
  assert.ok(!order.required.includes("tracking"));
  assert.deepEqual(core.validate(schema, v1), []);
  assert.deepEqual(core.validate(schema, v2).map((e) => core.pathText(e.path)), ["$.data[4].subtotal", "$.data[6].discount_code"]);
});
test("type generation covers optional, nullable, renamed and reserved names", () => {
  const schema = core.inferSchema({ items: [{ id: 1, "unit-price": 2.5, note: null }, { id: 2, class: "x", note: "y" }] });
  const ts = core.generateTypes(schema, "typescript"), go = core.generateTypes(schema, "go"), py = core.generateTypes(schema, "python");
  assert.match(ts, /"unit-price"\?: number;/);
  assert.match(ts, /note: string \| null;/);
  assert.match(go, /UnitPrice \*float64 `json:"unit-price,omitempty"`/);
  assert.match(go, /Note +\*string/);
  assert.match(py, /field_class: str \| None = Field\(default=None, alias="class"\)/);
  assert.match(core.generateTypes(core.inferSchema([1]), "typescript"), /export type ApiResponse = number\[\];/);
});
test("tables and CSV", () => {
  assert.equal(core.findTables(v1)[0].rows, 24);
  const t = core.toTable([{ a: 1, b: { c: 'say "hi"' } }, { a: null, d: [1, 2] }]);
  assert.deepEqual(t.columns, ["a", "b.c", "d"]);
  assert.equal(core.toCsv(t), 'a,b.c,d\r\n1,"say ""hi""",\r\n,,"[1,2]"\r\n');
});
test("request snippets quote their input", () => {
  const r = { method: "post", url: "https://api.example.com/x?a=1&b=2", headers: [{ name: "X-Note", value: "it's" }], body: '{"a":"it\'s"}', path: ["data", 0] };
  assert.match(core.snippet("curl", r), /-X POST 'https:\/\/api\.example\.com\/x\?a=1&b=2'/);
  assert.match(core.snippet("curl", r), /'X-Note: it'\\''s'/);
  assert.match(core.snippet("python", r), /selected = data\["data"\]\[0\]/);
  for (const { id } of core.SNIPPETS) assert.ok(core.snippet(id, r).includes("api.example.com"));
});
