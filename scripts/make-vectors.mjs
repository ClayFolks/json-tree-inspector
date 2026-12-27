// Made by Farbod Yekta.
// Writes tests/vectors.json, the shared cases that the Go and Python code must reproduce.
import { readFileSync, writeFileSync } from "node:fs";
import * as core from "../web/core.js";

const { samples } = JSON.parse(readFileSync(new URL("../data/samples.json", import.meta.url), "utf8"));
const [v1, v2] = samples.map((s) => core.parse(s.text).value);
const small = { v1: { ...v1, data: v1.data.slice(0, 6) }, v2: { ...v2, data: [...v2.data.slice(1, 6), v2.data.at(-1)] } };
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

const pairs = [
  { name: "orders by id", before: small.v1, after: small.v2, arrayKey: "id", ignore: ["request_id"] },
  { name: "orders by position", before: small.v1, after: small.v2, arrayKey: "", ignore: [] },
  { name: "types and nulls", before: { a: 1, b: null, c: [1, 2, 3], "x-y": "1" }, after: { a: "1", b: {}, c: [1], d: null, "x-y": "1" }, arrayKey: "", ignore: [] },
  { name: "repeated ids fall back to position", before: [{ id: 1 }, { id: 1 }], after: [{ id: 1 }, { id: 2 }], arrayKey: "id", ignore: [] },
  { name: "root replaced", before: [], after: {}, arrayKey: "", ignore: [] },
  { name: "same", before: small.v1, after: small.v1, arrayKey: "id", ignore: [] },
];
const documents = [["orders", small.v1], ["mixed", [{ a: 1, when: "2026-01-02" }, { a: 2.5, ip: "10.0.0.1" }, { a: null, "k k": [[], [true]] }]], ["empty", {}], ["scalar", "hello@example.com"], ["whole", [1, 2, 3e2]]];
const orders = core.inferSchema(small.v1, { enums: true });
const checks = [
  ["v1 fits itself", orders, small.v1],
  ["v2 against v1", core.inferSchema(small.v1, { enums: true, closed: true }), small.v2],
  ["bounds", { type: "array", minItems: 3, maxItems: 1, items: { type: "integer", minimum: 2, maximum: 5 } }, [1, 9]],
  ["text", { properties: { a: { minLength: 3 }, b: { maxLength: 1 }, c: { pattern: "^x" }, d: { format: "ipv4" }, e: { const: 4 } } }, { a: "é", b: "ab", c: "y", d: "300.1.1.1", e: true }],
  ["refs and choices", { $defs: { id: { type: "string", format: "uuid" } }, type: "object", required: ["id"], properties: { id: { $ref: "#/$defs/id" }, n: { anyOf: [{ type: "null" }, { type: "number" }] }, m: { oneOf: [{ type: "number" }, { type: "integer" }] }, z: { $ref: "#/$defs/none" }, no: false } }, { id: "nope", n: "x", m: 3, z: 1, no: 1 }],
  ["missing keys", { required: ["a", "b c"] }, {}],
  ["wrong root type", { type: ["array", "null"] }, 5],
];

const out = {
  diff: pairs.map((p) => ({ ...p, changes: core.diff(p.before, p.after, p).map((c) => ({ ...c, path: core.pathText(c.path) })).sort(byPath) })),
  documents: documents.map(([name, data]) => ({ name, data, stats: core.stats(data), schema: core.inferSchema(data) })),
  validate: checks.map(([name, schema, data]) => ({ name, schema, data, errors: core.validate(schema, data).map((e) => ({ path: core.pathText(e.path), message: e.message })) })),
};
writeFileSync(new URL("../tests/vectors.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("Wrote " + pairs.length + " diffs, " + documents.length + " documents and " + checks.length + " validations");
