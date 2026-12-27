// Made by Farbod Yekta.
// JSON Tree Inspector engine: strict parser, paths, search, JSONPath, diff, JSON Patch,
// schema inference and validation, type generation, tables and request snippets.
// Runs unchanged in browsers, Node.js and React Native.

export const MAX_DEPTH = 400;
const IDENT = /^[A-Za-z_$][\w$]*$/;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function typeOf(v) {
  if (v === null) return "null";
  return Array.isArray(v) ? "array" : typeof v;
}

function setKey(target, key, value) {
  if (key === "__proto__") Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
  else target[key] = value;
}

/* ---------- Parsing ---------- */

export class JsonError extends Error {
  constructor(message, line, column, offset) {
    super(message + " (line " + line + ", column " + column + ")");
    this.name = "JsonError";
    Object.assign(this, { line, column, offset });
  }
}

/** Strict JSON parser. Reports the exact error position, repeated keys and numbers that JavaScript cannot hold exactly. */
export function parse(text) {
  const n = text.length;
  const warnings = [];
  const path = [];
  const number = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  const fail = (message, at = i) => {
    const before = text.slice(0, at);
    const line = before.split("\n").length;
    throw new JsonError(message, line, at - before.lastIndexOf("\n"), at);
  };
  const space = () => { for (;;) { const c = text.charCodeAt(i); if (c === 32 || c === 10 || c === 13 || c === 9) i++; else return; } };

  const string = () => {
    const start = i++;
    for (;;) {
      if (i >= n) fail("Unterminated string", start);
      const c = text.charCodeAt(i);
      if (c === 34) { i++; break; }
      if (c < 32) fail("Line breaks and control characters must be escaped inside strings");
      if (c !== 92) { i++; continue; }
      const next = text[i + 1];
      if (next === "u") { if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail("Invalid unicode escape"); i += 6; }
      else if (next && "\"\\/bfnrt".includes(next)) i += 2;
      else fail("Invalid escape sequence");
    }
    return JSON.parse(text.slice(start, i));
  };

  const value = (depth) => {
    if (depth > MAX_DEPTH) fail("Nested deeper than " + MAX_DEPTH + " levels");
    space();
    if (i >= n) fail("Unexpected end of input");
    const c = text[i];
    if (c === '"') return string();
    if (c === "{") {
      const out = {};
      i++; space();
      if (text[i] === "}") { i++; return out; }
      for (;;) {
        space();
        if (text[i] !== '"') fail(text[i] === "}" ? "Trailing comma before }" : "Expected a property name in double quotes");
        const at = i, key = string();
        path.push(key);
        if (has(out, key)) warnings.push({ kind: "duplicate-key", path: path.slice(), offset: at });
        space();
        if (text[i] !== ":") fail("Expected : after the property name");
        i++;
        setKey(out, key, value(depth + 1));
        path.pop();
        space();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "}") { i++; return out; }
        fail("Expected , or }");
      }
    }
    if (c === "[") {
      const out = [];
      i++; space();
      if (text[i] === "]") { i++; return out; }
      for (;;) {
        space();
        if (text[i] === "]") fail("Trailing comma before ]");
        path.push(out.length);
        out.push(value(depth + 1));
        path.pop();
        space();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "]") { i++; return out; }
        fail("Expected , or ]");
      }
    }
    for (const [word, v] of [["true", true], ["false", false], ["null", null]]) if (text.startsWith(word, i)) { i += word.length; return v; }
    number.lastIndex = i;
    const m = number.exec(text);
    if (!m) fail("Unexpected character " + JSON.stringify(c));
    const v = Number(m[0]);
    if (!Number.isFinite(v)) fail("Number is out of range");
    if (!m[1] && !m[2] && !Number.isSafeInteger(v)) warnings.push({ kind: "unsafe-integer", path: path.slice(), raw: m[0], offset: i });
    i += m[0].length;
    return v;
  };

  const result = value(0);
  space();
  if (i < n) fail("Unexpected content after the JSON value");
  return { value: result, warnings };
}

/** Re-indents valid JSON text without touching its literals, so long IDs and repeated keys survive. indent 0 minifies. */
export function formatText(text, indent = 2) {
  const pad = typeof indent === "string" ? indent : " ".repeat(indent);
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) || [];
  if (!pad) return tokens.join("");
  let depth = 0, out = "";
  const line = () => "\n" + pad.repeat(depth);
  tokens.forEach((t, k) => {
    if (t === "{" || t === "[") {
      out += t;
      if (tokens[k + 1] !== "}" && tokens[k + 1] !== "]") { depth++; out += line(); }
    } else if (t === "}" || t === "]") {
      if (tokens[k - 1] !== "{" && tokens[k - 1] !== "[") { depth--; out += line(); }
      out += t;
    } else out += t === "," ? "," + line() : t === ":" ? ": " : t;
  });
  return out;
}

/* ---------- Paths ---------- */

/** JSONPath-style text for a list of segments. A segment is a key, an index, or { key, value } for matched array items. */
export function pathText(segments) {
  return "$" + segments.map((s) => {
    if (typeof s === "number") return "[" + s + "]";
    if (typeof s === "object") return "[" + s.key + "=" + JSON.stringify(s.value) + "]";
    return IDENT.test(s) ? "." + s : "[" + JSON.stringify(s) + "]";
  }).join("");
}
export const pointer = (segments) => segments.map((s) => "/" + String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
export const accessor = (segments, root = "data") => root + pathText(segments).slice(1);

export function get(value, segments) {
  let v = value;
  for (const s of segments) {
    if (v === null || typeof v !== "object" || !has(v, s)) return undefined;
    v = v[s];
  }
  return v;
}

/** Calls visit(value, segments) for every node, parents first. Return false from visit to stop. */
export function walk(value, visit, segments = []) {
  if (visit(value, segments) === false) return false;
  if (value !== null && typeof value === "object") {
    const keys = Array.isArray(value) ? value.keys() : Object.keys(value);
    for (const k of keys) if (walk(value[k], visit, segments.concat(k)) === false) return false;
  }
  return true;
}

export function stats(value) {
  const types = { object: 0, array: 0, string: 0, number: 0, boolean: 0, null: 0 };
  const keys = new Set();
  let nodes = 0, depth = 0;
  walk(value, (v, p) => {
    nodes++;
    types[typeOf(v)]++;
    if (p.length > depth) depth = p.length;
    if (p.length && typeof p[p.length - 1] === "string") keys.add(p[p.length - 1]);
  });
  return { nodes, depth, uniqueKeys: keys.size, types };
}

/** Finds nodes by key or scalar value. scope: "all", "keys" or "values". */
export function search(value, query, { scope = "all", regex = false, limit = 5000 } = {}) {
  if (!query) return [];
  const needle = query.toLowerCase();
  let test = (s) => s.toLowerCase().includes(needle);
  if (regex) { const re = new RegExp(query, "i"); test = (s) => re.test(s); }
  const found = [];
  walk(value, (v, p) => {
    const key = p[p.length - 1];
    const hit = (scope !== "values" && typeof key === "string" && test(key)) || (scope !== "keys" && (v === null || typeof v !== "object") && test(String(v)));
    if (hit) found.push(p);
    return found.length < limit;
  });
  return found;
}

/* ---------- JSONPath ---------- */

/** Evaluates JSONPath: names, indexes, slices, wildcards, unions, recursive descent and [?(...)] filters. */
export function query(root, expression) {
  const src = expression.trim();
  let i = 0;
  const fail = (m) => { throw new Error(m + " at character " + (i + 1)); };
  const space = () => { while (/\s/.test(src[i] || "")) i++; };
  const eat = (s) => { space(); if (!src.startsWith(s, i)) return false; i += s.length; return true; };
  const need = (s) => { if (!eat(s)) fail("Expected " + s); };
  const match = (re) => { re.lastIndex = i; const m = re.exec(src); if (m) i += m[0].length; return m && m[0]; };
  const quoted = () => {
    const q = src[i++];
    let out = "";
    while (src[i] !== q) {
      if (i >= src.length) fail("Unterminated string");
      if (src[i] === "\\") i++;
      out += src[i++] ?? "";
    }
    i++;
    return out;
  };

  const steps = () => {
    const list = [];
    for (;;) {
      let deep = false;
      if (src.startsWith("..", i)) { i += 2; deep = true; if (src[i] === "[") { list.push({ deep, picks: bracket() }); continue; } }
      else if (src[i] === ".") i++;
      else if (src[i] === "[") { list.push({ deep, picks: bracket() }); continue; }
      else return list;
      if (src[i] === "*") { i++; list.push({ deep, picks: [{ all: true }] }); continue; }
      const name = match(/[^\s.[\]()*,=<>!&|'"]+/y);
      if (!name) fail("Expected a property name");
      list.push({ deep, picks: [{ name }] });
    }
  };
  const bracket = () => {
    need("[");
    const picks = [];
    do {
      space();
      if (src[i] === "*") { i++; picks.push({ all: true }); }
      else if (src[i] === "'" || src[i] === '"') picks.push({ name: quoted() });
      else if (src[i] === "?") { i++; picks.push({ filter: or() }); }
      else {
        const m = match(/-?\d*(\s*:\s*-?\d*){0,2}/y);
        if (!m) fail("Expected an index, slice, name, * or filter");
        const parts = m.split(":").map((s) => (s.trim() === "" ? null : Number(s)));
        picks.push(parts.length === 1 ? { index: parts[0] } : { slice: parts });
      }
    } while (eat(","));
    need("]");
    return picks;
  };
  const or = () => { let a = and(); while (eat("||")) { const l = a, r = and(); a = (n) => l(n) || r(n); } return a; };
  const and = () => { let a = unary(); while (eat("&&")) { const l = a, r = unary(); a = (n) => l(n) && r(n); } return a; };
  const unary = () => {
    space();
    if (src[i] === "!" && src[i + 1] !== "=") { i++; const a = unary(); return (n) => !a(n); }
    if (eat("(")) { const a = or(); need(")"); return a; }
    const left = operand();
    space();
    const op = match(/==|!=|<=|>=|<|>|=~/y);
    if (!op) return (n) => { const v = left(n); return left.isPath ? v !== undefined : Boolean(v); };
    const right = operand();
    if (op === "==") return (n) => equal(left(n), right(n));
    if (op === "!=") return (n) => !equal(left(n), right(n));
    if (op === "=~") return (n) => { const a = left(n); return typeof a === "string" && new RegExp(right(n)).test(a); };
    return (n) => {
      const a = left(n), b = right(n);
      if (typeof a !== typeof b || (typeof a !== "number" && typeof a !== "string")) return false;
      return op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b;
    };
  };
  const operand = () => {
    space();
    const c = src[i];
    if (c === "@" || c === "$") {
      i++;
      const list = steps();
      const f = (node) => {
        const last = list[list.length - 1];
        const base = c === "@" ? node : root;
        const hits = run([{ value: base, path: [] }], list);
        if (hits.length) return hits[0].value;
        if (last && !last.deep && last.picks[0].name === "length") {
          const parent = run([{ value: base, path: [] }], list.slice(0, -1))[0];
          if (parent && (Array.isArray(parent.value) || typeof parent.value === "string")) return parent.value.length;
        }
        return undefined;
      };
      f.isPath = true;
      return f;
    }
    if (c === "'" || c === '"') { const s = quoted(); return () => s; }
    const word = match(/true|false|null|-?\d+(\.\d+)?([eE][+-]?\d+)?/y);
    if (!word) fail("Expected a value or @ path");
    const v = JSON.parse(word);
    return () => v;
  };

  const children = ({ value, path }) => (Array.isArray(value) ? value.map((v, k) => ({ value: v, path: path.concat(k) })) : isObject(value) ? Object.keys(value).map((k) => ({ value: value[k], path: path.concat(k) })) : []);
  const descend = (node, out) => { out.push(node); for (const c of children(node)) descend(c, out); return out; };
  const pick = (node, p) => {
    const { value: v, path } = node;
    if (p.all) return children(node);
    if (p.filter) return children(node).filter((c) => p.filter(c.value));
    if (p.name !== undefined) return v !== null && typeof v === "object" && !Array.isArray(v) && has(v, p.name) ? [{ value: v[p.name], path: path.concat(p.name) }] : [];
    if (!Array.isArray(v)) return [];
    if (p.index !== undefined) { const k = p.index < 0 ? v.length + p.index : p.index; return k >= 0 && k < v.length ? [{ value: v[k], path: path.concat(k) }] : []; }
    const step = p.slice[2] ?? 1, out = [];
    if (step === 0) return [];
    const fix = (x, d) => (x === null ? d : x < 0 ? v.length + x : x);
    if (step > 0) for (let k = Math.max(0, fix(p.slice[0], 0)); k < Math.min(v.length, fix(p.slice[1], v.length)); k += step) out.push({ value: v[k], path: path.concat(k) });
    else for (let k = Math.min(v.length - 1, fix(p.slice[0], v.length - 1)); k > Math.max(-1, fix(p.slice[1], -1)); k += step) out.push({ value: v[k], path: path.concat(k) });
    return out;
  };
  const run = (nodes, list) => list.reduce((now, { deep, picks }) => (deep ? now.flatMap((x) => descend(x, [])) : now).flatMap((x) => picks.flatMap((p) => pick(x, p))), nodes);

  if (src[i] !== "$") fail("A JSONPath starts with $");
  i++;
  const list = steps();
  space();
  if (i < src.length) fail("Unexpected " + src[i]);
  return run([{ value: root, path: [] }], list);
}

/* ---------- Diff ---------- */

export function equal(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => has(b, k) && equal(a[k], b[k]));
}

/** Lists what changed from a to b. arrayKey matches array items by an ID field; ignore skips property names. */
export function diff(a, b, { arrayKey = "", ignore = [] } = {}) {
  const out = [];
  const skip = new Set(ignore);
  const keyed = (list) => {
    if (!arrayKey) return null;
    const map = new Map();
    for (const item of list) {
      if (!isObject(item) || !has(item, arrayKey) || typeof item[arrayKey] === "object" || map.has(item[arrayKey])) return null;
      map.set(item[arrayKey], item);
    }
    return map;
  };
  const go = (x, y, path) => {
    if (isObject(x) && isObject(y)) {
      for (const k of Object.keys(x)) {
        if (skip.has(k)) continue;
        if (has(y, k)) go(x[k], y[k], path.concat(k));
        else out.push({ op: "removed", path: path.concat(k), before: x[k] });
      }
      for (const k of Object.keys(y)) if (!has(x, k) && !skip.has(k)) out.push({ op: "added", path: path.concat(k), after: y[k] });
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      const mx = keyed(x), my = mx && keyed(y);
      if (mx && my) {
        for (const [id, item] of mx) {
          const p = path.concat({ key: arrayKey, value: id });
          if (my.has(id)) go(item, my.get(id), p);
          else out.push({ op: "removed", path: p, before: item });
        }
        for (const [id, item] of my) if (!mx.has(id)) out.push({ op: "added", path: path.concat({ key: arrayKey, value: id }), after: item });
        return;
      }
      const shared = Math.min(x.length, y.length);
      for (let k = 0; k < shared; k++) go(x[k], y[k], path.concat(k));
      for (let k = shared; k < y.length; k++) out.push({ op: "added", path: path.concat(k), after: y[k] });
      for (let k = x.length - 1; k >= shared; k--) out.push({ op: "removed", path: path.concat(k), before: x[k] });
      return;
    }
    if (!equal(x, y)) out.push({ op: "changed", path, before: x, after: y, typeChanged: typeOf(x) !== typeOf(y) });
  };
  go(a, b, []);
  return out;
}

/** RFC 6902 operations that turn a into b. */
export function jsonPatch(a, b) {
  return diff(a, b).map((d) => {
    const path = pointer(d.path);
    return d.op === "removed" ? { op: "remove", path } : { op: d.op === "added" ? "add" : "replace", path, value: d.after };
  });
}

/* ---------- JSON Schema ---------- */

const FORMATS = {
  "date-time": /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/,
  date: /^\d{4}-\d\d-\d\d$/,
  uuid: /^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  uri: /^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/,
  ipv4: /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/,
};
// Only all-lowercase or all-uppercase codes count as enums, so names and cities stay plain strings.
const CODE = /^([a-z0-9]+([_-][a-z0-9]+)*|[A-Z0-9]+([_-][A-Z0-9]+)*)$/;
const TYPE_ORDER = ["null", "boolean", "integer", "number", "string", "array", "object"];

/** Builds a draft 2020-12 schema from one value, merging every array item it sees. */
export function inferSchema(value, { title = "", enums = false, closed = false } = {}) {
  const build = (samples) => {
    const types = new Set(samples.map((v) => (typeof v === "number" ? (Number.isInteger(v) ? "integer" : "number") : typeOf(v))));
    if (types.has("number")) types.delete("integer");
    const list = TYPE_ORDER.filter((t) => types.has(t));
    const out = {};
    if (list.length) out.type = list.length === 1 ? list[0] : list;
    const strings = samples.filter((v) => typeof v === "string");
    if (strings.length) {
      const format = Object.keys(FORMATS).find((f) => strings.every((s) => FORMATS[f].test(s)));
      const unique = [...new Set(strings)];
      if (format) out.format = format;
      else if (enums && list.every((t) => t === "string" || t === "null") && strings.length >= 4 && unique.length <= 6 && unique.length <= strings.length / 2 && unique.every((s) => CODE.test(s))) out.enum = unique.sort().concat(types.has("null") ? [null] : []);
    }
    const arrays = samples.filter(Array.isArray);
    if (arrays.length) { const items = arrays.flat(1); if (items.length) out.items = build(items); }
    const objects = samples.filter(isObject);
    if (objects.length) {
      const fields = new Map();
      for (const o of objects) for (const k of Object.keys(o)) { if (!fields.has(k)) fields.set(k, []); fields.get(k).push(o[k]); }
      out.properties = {};
      for (const [k, v] of fields) setKey(out.properties, k, build(v));
      const required = [...fields].filter(([, v]) => v.length === objects.length).map(([k]) => k);
      if (required.length) out.required = required;
      if (closed) out.additionalProperties = false;
    }
    return out;
  };
  return { $schema: "https://json-schema.org/draft/2020-12/schema", ...(title ? { title } : {}), ...build([value]) };
}

/** Checks a value against the common JSON Schema keywords. Returns a list of { path, message }. */
export function validate(schema, value) {
  const errors = [];
  const check = (s, v, path, report) => {
    const bad = (message) => report.push({ path, message });
    if (s === true || s === undefined) return;
    if (s === false) { bad("is not allowed here"); return; }
    if (s.$ref) {
      if (!s.$ref.startsWith("#")) { bad("uses a remote $ref, which is not supported"); return; }
      const target = get(schema, s.$ref.slice(1).split("/").slice(1).map((k) => decodeURIComponent(k).replace(/~1/g, "/").replace(/~0/g, "~")));
      if (target === undefined) bad("points to a missing $ref: " + s.$ref); else check(target, v, path, report);
    }
    const type = typeOf(v);
    if (s.type) {
      const allowed = [].concat(s.type);
      if (!allowed.some((t) => t === type || (t === "integer" && Number.isInteger(v)))) { bad("should be " + allowed.join(" or ") + ", got " + type); return; }
    }
    if (s.enum && !s.enum.some((e) => equal(e, v))) bad("should be one of " + JSON.stringify(s.enum));
    if (has(s, "const") && !equal(s.const, v)) bad("should equal " + JSON.stringify(s.const));
    if (type === "string") {
      const length = [...v].length;
      if (length < s.minLength) bad("should have at least " + s.minLength + " characters");
      if (length > s.maxLength) bad("should have at most " + s.maxLength + " characters");
      if (s.pattern && !new RegExp(s.pattern, "u").test(v)) bad("should match " + s.pattern);
      if (s.format && FORMATS[s.format] && !FORMATS[s.format].test(v)) bad("should be a valid " + s.format);
    }
    if (type === "number") {
      if (v < s.minimum) bad("should be at least " + s.minimum);
      if (v > s.maximum) bad("should be at most " + s.maximum);
    }
    if (type === "array") {
      if (v.length < s.minItems) bad("should have at least " + s.minItems + " items");
      if (v.length > s.maxItems) bad("should have at most " + s.maxItems + " items");
      if (s.items !== undefined) v.forEach((x, k) => check(s.items, x, path.concat(k), report));
    }
    if (type === "object") {
      const props = s.properties || {};
      for (const k of s.required || []) if (!has(v, k)) report.push({ path: path.concat(k), message: "is required but missing" });
      for (const k of Object.keys(v)) {
        if (has(props, k)) check(props[k], v[k], path.concat(k), report);
        else if (s.additionalProperties !== undefined) check(s.additionalProperties, v[k], path.concat(k), report);
      }
    }
    const passes = (list) => list.filter((x) => { const r = []; check(x, v, path, r); return !r.length; }).length;
    for (const x of s.allOf || []) check(x, v, path, report);
    if (s.anyOf && !passes(s.anyOf)) bad("does not match any allowed shape");
    if (s.oneOf && passes(s.oneOf) !== 1) bad("should match exactly one allowed shape");
  };
  check(schema, value, [], errors);
  return errors;
}

/* ---------- Type generation ---------- */

export const TYPE_LANGUAGES = [{ id: "typescript", label: "TypeScript", ext: "ts" }, { id: "go", label: "Go", ext: "go" }, { id: "python", label: "Python (Pydantic)", ext: "py" }];
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
const pascal = (s) => { const p = words(s).map((w) => w[0].toUpperCase() + w.slice(1)).join(""); return !p ? "Item" : /^\d/.test(p) ? "N" + p : p; };
const singular = (s) => (/ies$/i.test(s) ? s.replace(/ies$/i, "y") : /(ss|us|is)$/i.test(s) ? s : /(ches|shes|xes|sses)$/i.test(s) ? s.slice(0, -2) : s.replace(/s$/i, ""));
const PY_RESERVED = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "));

export function generateTypes(schema, language, rootName = "ApiResponse") {
  const models = [];
  const used = new Set();
  const GO = { string: "string", integer: "int64", number: "float64", boolean: "bool" };
  const PY = { string: "str", integer: "int", number: "float", boolean: "bool" };
  const TS = { string: "string", integer: "number", number: "number", boolean: "boolean" };

  const typeFor = (s, name) => {
    const all = [].concat(s.type || []);
    const nullable = all.includes("null");
    const kinds = all.filter((t) => t !== "null");
    const parts = kinds.map((t) => {
      if (t === "array") {
        const inner = s.items ? typeFor(s.items, singular(name)) : null;
        if (language === "typescript") return inner ? (inner.text.includes("|") ? "(" + inner.text + ")" : inner.text) + "[]" : "unknown[]";
        if (language === "go") return "[]" + (inner ? inner.text : "any");
        return "list[" + (inner ? inner.text : "Any") + "]";
      }
      if (t === "object") {
        if (!s.properties || !Object.keys(s.properties).length) return { typescript: "Record<string, unknown>", go: "map[string]any", python: "dict[str, Any]" }[language];
        return model(s, name);
      }
      if (t === "string" && s.enum && language === "typescript") return s.enum.filter((e) => e !== null).map((e) => JSON.stringify(e)).join(" | ");
      return (language === "typescript" ? TS : language === "go" ? GO : PY)[t];
    });
    if (language === "go") {
      if (parts.length !== 1) return { text: "any", nullable };
      return { text: nullable && !/^(\[\]|map\[)/.test(parts[0]) ? "*" + parts[0] : parts[0], nullable };
    }
    if (!parts.length) return { text: language === "typescript" ? (nullable ? "null" : "unknown") : "Any", nullable };
    return { text: parts.join(" | ") + (nullable ? (language === "typescript" ? " | null" : " | None") : ""), nullable };
  };

  const model = (s, wanted) => {
    let name = pascal(wanted), k = 2;
    while (used.has(name)) name = pascal(wanted) + k++;
    used.add(name);
    const slot = { name, lines: [] };
    if (language !== "python") models.push(slot);
    const required = new Set(s.required || []);
    const fields = new Set();
    for (const key of Object.keys(s.properties)) {
      const t = typeFor(s.properties[key], key);
      const optional = !required.has(key);
      if (language === "typescript") slot.lines.push("  " + (IDENT.test(key) ? key : JSON.stringify(key)) + (optional ? "?" : "") + ": " + t.text + ";");
      else if (language === "go") {
        let field = pascal(key).replace(/(Id|Url|Api|Uuid|Sku|Ip)(?=[A-Z]|$)/g, (m) => m.toUpperCase());
        const base = field; let c = 2;
        while (fields.has(field)) field = base + c++;
        fields.add(field);
        const text = optional && !/^(\*|\[\]|map\[|any)/.test(t.text) ? "*" + t.text : t.text;
        slot.lines.push([field, text, "`json:" + JSON.stringify(key + (optional ? ",omitempty" : "")) + "`"]);
      } else {
        let field = words(key).join("_").toLowerCase() || "field";
        if (/^\d/.test(field) || PY_RESERVED.has(field)) field = "field_" + field;
        const base = field; let c = 2;
        while (fields.has(field)) field = base + "_" + c++;
        fields.add(field);
        const text = optional && !t.nullable && t.text !== "Any" ? t.text + " | None" : t.text;
        const alias = field !== key;
        slot.lines.push("    " + field + ": " + text + (alias ? " = Field(" + (optional ? "default=None, " : "") + "alias=" + JSON.stringify(key) + ")" : optional ? " = None" : ""));
      }
    }
    if (language === "python") models.push(slot);
    return name;
  };

  const root = typeFor(schema, [].concat(schema.type).includes("array") ? rootName + "Item" : rootName);
  const direct = models.some((m) => m.name === pascal(rootName));
  if (language === "typescript") return models.map((m) => "export interface " + m.name + " {\n" + m.lines.join("\n") + "\n}\n").join("\n") + (direct ? "" : (models.length ? "\n" : "") + "export type " + pascal(rootName) + " = " + root.text + ";\n");
  if (language === "go") {
    const body = models.map((m) => {
      const w = [0, 1].map((c) => Math.max(...m.lines.map((l) => l[c].length)));
      return "type " + m.name + " struct {\n" + m.lines.map((l) => "\t" + l[0].padEnd(w[0]) + " " + l[1].padEnd(w[1]) + " " + l[2]).join("\n") + "\n}\n";
    }).join("\n");
    return "package api\n\n" + body + (direct ? "" : (models.length ? "\n" : "") + "type " + pascal(rootName) + " " + root.text + "\n");
  }
  const code = models.map((m) => "class " + m.name + "(BaseModel):\n" + m.lines.join("\n") + "\n").join("\n\n");
  const tail = direct ? "" : (models.length ? "\n\n" : "") + pascal(rootName) + " = " + root.text + "\n";
  const uses = code + tail;
  const imports = (/\bAny\b/.test(uses) ? "from typing import Any\n\n" : "") + (models.length ? "from pydantic import BaseModel" + (uses.includes("Field(") ? ", Field" : "") + "\n" : "");
  return "from __future__ import annotations\n\n" + (imports ? imports + "\n\n" : "") + uses;
}

/* ---------- Tables ---------- */

/** Paths of every array that holds at least one object. */
export function findTables(value, limit = 200) {
  const found = [];
  walk(value, (v, p) => { if (Array.isArray(v) && v.some(isObject)) found.push({ path: p, rows: v.length }); return found.length < limit; });
  return found;
}

/** Flattens an array of objects into rows. Nested objects become dotted columns; arrays stay as JSON. */
export function toTable(list) {
  const columns = [];
  const seen = new Set();
  const rows = list.map((item) => {
    const row = {};
    const put = (o, prefix) => {
      for (const k of Object.keys(o)) {
        const name = prefix ? prefix + "." + k : k;
        if (isObject(o[k]) && Object.keys(o[k]).length) { put(o[k], name); continue; }
        if (!seen.has(name)) { seen.add(name); columns.push(name); }
        setKey(row, name, o[k]);
      }
    };
    put(isObject(item) ? item : { value: item }, "");
    return row;
  });
  return { columns, rows };
}
export const cellText = (v) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const csvCell = (v) => { const s = cellText(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = ({ columns, rows }) => [columns.map(csvCell).join(","), ...rows.map((r) => columns.map((c) => csvCell(has(r, c) ? r[c] : "")).join(","))].join("\r\n") + "\r\n";

/* ---------- Request snippets ---------- */

export const SNIPPETS = [{ id: "curl", label: "cURL" }, { id: "fetch", label: "JavaScript fetch" }, { id: "typescript", label: "TypeScript fetch" }, { id: "python", label: "Python requests" }, { id: "go", label: "Go net/http" }];

/** Request code in one of SNIPPETS. path (segments) adds a line that reads one value from the response. */
export function snippet(id, { method = "GET", url, headers = [], body = "", path = null, typeName = "ApiResponse" }) {
  const q = JSON.stringify;
  const verb = method.toUpperCase();
  const send = body && verb !== "GET" && verb !== "HEAD" ? body : "";
  const list = headers.filter((h) => h.name);
  if (id === "curl") {
    const sh = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
    return ["curl --fail-with-body --silent --show-error" + (verb === "GET" ? "" : " -X " + verb) + " " + sh(url), ...list.map((h) => "  -H " + sh(h.name + ": " + h.value)), ...(send ? ["  --data " + sh(send)] : [])].join(" \\\n") + "\n";
  }
  if (id === "fetch" || id === "typescript") {
    const ts = id === "typescript";
    const init = [];
    if (verb !== "GET") init.push("  method: " + q(verb) + ",");
    if (list.length) init.push("  headers: {", ...list.map((h) => "    " + q(h.name) + ": " + q(h.value) + ","), "  },");
    if (send) init.push("  body: " + q(send) + ",");
    return "const response = await fetch(" + q(url) + (init.length ? ", {\n" + init.join("\n") + "\n}" : "") + ");\nif (!response.ok) throw new Error(`HTTP ${response.status}`);\nconst data" + (ts ? ": " + typeName : "") + " = await response.json();\n" + (path && path.length ? "\nconst selected = " + accessor(path) + ";\n" : "");
  }
  if (id === "python") {
    const args = [q(verb), q(url)];
    const lines = ["import requests", "", "response = requests.request(", ...args.map((a) => "    " + a + ",")];
    if (list.length) lines.push("    headers={", ...list.map((h) => "        " + q(h.name) + ": " + q(h.value) + ","), "    },");
    if (send) lines.push("    data=" + q(send) + ".encode(),");
    lines.push("    timeout=30,", ")", "response.raise_for_status()", "data = response.json()");
    if (path && path.length) lines.push("", "selected = data" + path.map((s) => "[" + q(s) + "]").join(""));
    return lines.join("\n") + "\n";
  }
  if (id === "go") {
    const set = list.map((h) => "\treq.Header.Set(" + q(h.name) + ", " + q(h.value) + ")");
    return ["package main", "", "import (", '\t"encoding/json"', '\t"fmt"', '\t"log"', '\t"net/http"', ...(send ? ['\t"strings"'] : []), ")", "", "func main() {",
      "\treq, err := http.NewRequest(" + q(verb) + ", " + q(url) + ", " + (send ? "strings.NewReader(" + q(send) + ")" : "nil") + ")",
      "\tif err != nil {", "\t\tlog.Fatal(err)", "\t}", ...set,
      "\tres, err := http.DefaultClient.Do(req)", "\tif err != nil {", "\t\tlog.Fatal(err)", "\t}", "\tdefer res.Body.Close()",
      "\tif res.StatusCode >= 400 {", "\t\tlog.Fatal(res.Status)", "\t}", "\tvar data any", "\tif err := json.NewDecoder(res.Body).Decode(&data); err != nil {", "\t\tlog.Fatal(err)", "\t}", "\tfmt.Println(data)", "}"].join("\n") + "\n";
  }
  throw new Error("Unknown snippet: " + id);
}
