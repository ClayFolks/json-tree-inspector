// Made by Farbod Yekta.
import * as core from "./core.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => Number(n).toLocaleString("en-US");
const plural = (n, one, many = one + "s") => num(n) + " " + (n === 1 ? one : many);
const bytes = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB");
const sizeOf = (s) => new Blob([s]).size;

const FREE_BYTES = 256 * 1024, FREE_ROWS = 10, FREE_CHANGES = 3, FREE_LINES = 12, ROW = 25, PAGE = 300;
const VIEWS = [["tree", "Tree"], ["table", "Table"], ["query", "JSONPath", 1], ["diff", "Diff", 1], ["schema", "Schema", 1], ["types", "Types", 1], ["request", "Request"]];
const DEFAULT_QUERY = "$.data[?(@.status == 'shipped' && @.subtotal > 200)].customer.name";

const blank = () => ({ text: "", value: undefined, ok: false, error: null, warnings: [], raw: new Map(), name: "", stats: null, http: null, open: new Set([""]), sel: "" });
const docs = { a: blank(), b: blank() };
let slot = "a", view = "tree", samples = [], rows = [], hits = [], hitAt = -1;
const find = { q: "", scope: "all", regex: false, only: false };
const table = { path: null, q: "", sort: "", dir: 1, shown: PAGE };
const query = { text: DEFAULT_QUERY };
const compare = { arrayKey: "id", ignore: "", op: "all" };
const schema = { enums: true, closed: false };
const types = { lang: "typescript", root: "ApiResponse" };
const request = { method: "GET", url: "https://api.example.com/v1/orders", headers: "Accept: application/json", body: "", into: "a", lang: "curl", busy: false };

const doc = () => docs[slot];
const work = $("#work"), editor = $("#editor");
const pro = window.ClayFolksPro.init({ ...window.ClayFolksProConfig, app: "json-tree-inspector", mount: "#pro-slot", freeLabel: "Free preview", onChange: () => { if (samples.length) { reparse(); render(); } } });
const unlocked = () => pro.isUnlocked();

/* ---------- Small helpers ---------- */

let toastTimer;
function toast(message) { const t = $("#toast"); t.textContent = message; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2200); }
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(what + " copied"); } catch { toast("The browser blocked clipboard access"); }
}
function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const locked = (title, text) => '<div class="locked"><p><strong>' + esc(title) + '</strong><br><span class="dim">' + esc(text) + '</span></p><button type="button" class="btn primary" data-act="unlock">Unlock Pro</button></div>';
const seg = (name, items, on) => '<div class="seg" role="group">' + items.map(([id, label]) => '<button type="button" data-set="' + name + '" data-value="' + id + '" class="' + (id === on ? "on" : "") + '" aria-pressed="' + (id === on) + '">' + esc(label) + "</button>").join("") + "</div>";
const empty = (title, text, button = "") => '<div class="empty"><h2>' + esc(title) + "</h2><p>" + esc(text) + "</p>" + button + "</div>";
const show = (v, limit = 160) => { const s = typeof v === "string" ? JSON.stringify(v) : v !== null && typeof v === "object" ? JSON.stringify(v) : String(v); return s.length > limit ? s.slice(0, limit) + "…" : s; };
const segmentsOf = (ptr, value) => {
  const out = []; let v = value;
  for (const raw of ptr.split("/").slice(1)) { const k = raw.replace(/~1/g, "/").replace(/~0/g, "~"); const s = Array.isArray(v) ? Number(k) : k; out.push(s); v = v?.[s]; }
  return out;
};
const resolve = (path, value) => { const out = []; let v = value; for (const s of path) { const k = typeof s === "object" ? v.findIndex((x) => x && x[s.key] === s.value) : s; if (k === -1 || v == null) return null; out.push(k); v = v[k]; } return out; };

/* ---------- Documents ---------- */

function analyse(d) {
  Object.assign(d, { ok: false, error: null, value: undefined, warnings: [], raw: new Map(), stats: null });
  if (!d.text.trim()) return;
  d.size = sizeOf(d.text);
  if (d.size > FREE_BYTES && !unlocked()) { d.error = { message: "This payload is " + bytes(d.size) + ". The free preview opens up to 256 KB.", pro: true }; return; }
  try {
    const { value, warnings } = core.parse(d.text);
    Object.assign(d, { value, warnings, ok: true, stats: core.stats(value) });
    for (const w of warnings) if (w.raw) d.raw.set(core.pointer(w.path), w.raw);
    if (core.get(value, segmentsOf(d.sel, value)) === undefined) d.sel = "";
  } catch (e) { d.error = e; }
}
function reparse() { analyse(docs.a); analyse(docs.b); refind(); }

function load(target, text, name, http = null) {
  const d = Object.assign(blank(), { text, name, http });
  docs[target] = d;
  analyse(d);
  openLevels(d, 2);
  if (target === slot) table.path = null;
}
function openLevels(d, depth) {
  d.open = new Set();
  if (!d.ok) return;
  core.walk(d.value, (v, p) => { if (v !== null && typeof v === "object" && p.length < depth) d.open.add(core.pointer(p)); });
}
function syncEditor() { editor.value = doc().text; gutter(); editor.scrollTop = 0; }
function gutter() {
  const lines = (editor.value.match(/\n/g) || []).length + 1;
  const g = $("#gutter");
  if (g.dataset.n !== String(lines)) { g.dataset.n = lines; g.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n"); }
  g.scrollTop = editor.scrollTop;
}

/* ---------- Shell ---------- */

function render() {
  $("#tabs").innerHTML = VIEWS.map(([id, label, gated], i) => '<button type="button" role="tab" data-view="' + id + '" aria-selected="' + (id === view) + '" title="Alt+' + (i + 1) + '">' + label + (gated && !unlocked() ? '<span class="pro">Pro</span>' : "") + "</button>").join("");
  for (const b of document.querySelectorAll("[data-slot]")) { b.classList.toggle("on", b.dataset.slot === slot); b.setAttribute("aria-pressed", b.dataset.slot === slot); }
  const d = doc();
  const p = $("#problem");
  p.hidden = !d.error;
  if (d.error) p.innerHTML = "<span>" + esc(d.error.message) + "</span>" + (d.error.pro ? '<button type="button" class="btn primary" data-act="unlock">Unlock Pro</button>' : '<button type="button" class="btn" data-act="goto-error">Show</button>');
  $("#stFile").textContent = "Response " + slot.toUpperCase() + (d.name ? ": " + d.name : "");
  $("#stStats").textContent = d.ok ? bytes(d.size) + ", " + plural(d.stats.nodes, "node") + ", depth " + d.stats.depth : "";
  const big = d.warnings.filter((w) => w.raw).length, dup = d.warnings.length - big;
  $("#stWarn").textContent = [big && plural(big, "number") + " too large for JavaScript", dup && plural(dup, "repeated key")].filter(Boolean).join(", ");
  const needsDoc = view !== "request" && view !== "diff";
  if (needsDoc && !d.ok) work.innerHTML = d.error ? empty(d.error.pro ? "Payload over the preview limit" : "This is not valid JSON yet", d.error.message) : empty("Response " + slot.toUpperCase() + " is empty", "Paste JSON on the left, open a file, or load a sample.");
  else VIEW[view]();
  inspector();
}

function inspector() {
  const el = $("#inspector"), d = doc();
  if (!d.ok) { el.innerHTML = '<section><h2>Selected node</h2><p class="dim">Select a node to see its path and value.</p></section>'; return; }
  const path = segmentsOf(d.sel, d.value), v = core.get(d.value, path), type = core.typeOf(v), box = v !== null && typeof v === "object";
  const facts = [["Type", type]];
  if (box) { const s = core.stats(v); facts.push([type === "array" ? "Items" : "Keys", num(type === "array" ? v.length : Object.keys(v).length)], ["Nodes", num(s.nodes)], ["Depth", s.depth], ["Size", bytes(sizeOf(JSON.stringify(v)))]); }
  if (type === "string") {
    facts.push(["Length", num([...v].length)]);
    if (/^\d{4}-\d\d-\d\d(T|$)/.test(v) && !isNaN(Date.parse(v))) facts.push(["Local time", new Date(v).toLocaleString()]);
  }
  if (type === "number" && Number.isInteger(v) && v > 1e9 && v < 4e12) facts.push(["As a date", new Date(v < 1e11 ? v * 1000 : v).toLocaleString()]);
  const raw = d.raw.get(d.sel);
  const body = raw || (box ? JSON.stringify(v, null, 2) : type === "string" ? v : String(v));
  el.innerHTML = "<section><h2>" + esc(path.length ? path[path.length - 1] : "Root") + "</h2><dl>" + facts.map(([k, x]) => "<dt>" + k + "</dt><dd>" + esc(x) + "</dd>").join("") + "</dl>" + (raw ? '<p class="warn">JavaScript reads this as ' + esc(String(v)) + ". Send it as a string to keep every digit.</p>" : "") + "</section>" +
    '<section><h2>Copy path</h2><div class="copy-list">' + [["path", "JSONPath", core.pathText(path)], ["ptr", "Pointer", core.pointer(path) || '""'], ["js", "JavaScript", core.accessor(path)]].map(([id, label, t]) => '<button type="button" data-copy="' + id + '" title="' + esc(t) + '"><span>' + label + "</span><code>" + esc(t) + "</code></button>").join("") + "</div></section>" +
    '<section><h2>Value</h2><pre tabindex="0" aria-label="Value">' + esc(body.length > 4000 ? body.slice(0, 4000) + "\n…" : body) + '</pre><p style="margin-top:9px"><button type="button" class="btn" data-copy="value">Copy value</button></p></section>' +
    (d.http ? "<section><h2>HTTP response</h2><dl>" + [["Status", d.http.status], ["Time", d.http.ms + " ms"], ...d.http.headers].map(([k, x]) => "<dt title=\"" + esc(k) + "\">" + esc(k) + "</dt><dd>" + esc(x) + "</dd>").join("") + "</dl></section>" : "");
}

/* ---------- Tree ---------- */

function refind() {
  hits = []; hitAt = -1; find.error = "";
  const d = doc();
  if (!d.ok || !find.q) return;
  try { hits = core.search(d.value, find.q, find).map(core.pointer); } catch { find.error = "Not a valid regular expression"; }
}
function buildRows() {
  const d = doc(), out = [];
  let keep = null;
  if (find.only && find.q) { keep = new Set([""]); for (const h of hits) { let p = h; while (p) { keep.add(p); p = p.slice(0, p.lastIndexOf("/")); } } }
  const visit = (v, key, ptr, depth) => {
    if (keep && !keep.has(ptr)) return;
    out.push({ v, key, ptr, depth });
    if (v === null || typeof v !== "object" || !d.open.has(ptr)) return;
    if (Array.isArray(v)) v.forEach((x, i) => visit(x, i, ptr + "/" + i, depth + 1));
    else for (const k of Object.keys(v)) visit(v[k], k, ptr + core.pointer([k]), depth + 1);
  };
  visit(d.value, null, "", 0);
  rows = out;
}
const summary = (v) => {
  if (Array.isArray(v)) return "[" + plural(v.length, "item") + "]";
  const keys = Object.keys(v), few = keys.filter((k) => v[k] === null || typeof v[k] !== "object").slice(0, 3);
  return "{" + plural(keys.length, "key") + "}" + (few.length ? "  " + few.map((k) => k + ": " + show(v[k], 28)).join(", ") : "");
};
function marked(text, on) {
  if (!on || !find.q || find.regex) return esc(text);
  const i = text.toLowerCase().indexOf(find.q.toLowerCase());
  return i < 0 ? esc(text) : esc(text.slice(0, i)) + "<mark>" + esc(text.slice(i, i + find.q.length)) + "</mark>" + esc(text.slice(i + find.q.length));
}
function paintRows() {
  const tree = $("#tree");
  if (!tree) return;
  const d = doc(), hit = new Set(hits);
  const from = Math.max(0, Math.floor(tree.scrollTop / ROW) - 12), to = Math.min(rows.length, from + Math.ceil(tree.clientHeight / ROW) + 24);
  $("#spacer").style.height = rows.length * ROW + "px";
  const box = $("#rows");
  box.style.transform = "translateY(" + from * ROW + "px)";
  box.innerHTML = rows.slice(from, to).map((r, i) => {
    const container = r.v !== null && typeof r.v === "object", open = container && d.open.has(r.ptr), type = core.typeOf(r.v);
    const name = r.key === null ? '<span class="ix">root</span>' : typeof r.key === "number" ? '<span class="ix">' + r.key + "</span>" : '<span class="k">' + marked(r.key, find.scope !== "values") + "</span>";
    const text = container ? (open ? (Array.isArray(r.v) ? "[" + r.v.length + "]" : "") : summary(r.v)) : d.raw.get(r.ptr) || show(r.v, 400);
    return '<div class="row' + (r.ptr === d.sel ? " sel" : "") + (hit.has(r.ptr) ? " hit" : "") + '" role="treeitem" id="r' + (from + i) + '" data-i="' + (from + i) + '" aria-level="' + (r.depth + 1) + '" aria-selected="' + (r.ptr === d.sel) + '"' + (container ? ' aria-expanded="' + open + '"' : "") + ' style="padding-left:' + (6 + r.depth * 17) + 'px"><span class="tw">' + (container ? (open ? "▼" : "▶") : "") + "</span>" + name + '<span class="c">: </span><span class="v t-' + type + '">' + marked(text, !container && find.scope !== "keys") + "</span></div>";
  }).join("");
  const at = rows.findIndex((r) => r.ptr === d.sel);
  if (at >= from && at < to) tree.setAttribute("aria-activedescendant", "r" + at); else tree.removeAttribute("aria-activedescendant");
}
function select(ptr, reveal = true) {
  const d = doc();
  d.sel = ptr;
  for (let p = ptr; p;) { p = p.slice(0, p.lastIndexOf("/")); d.open.add(p); }
  if (view === "tree") {
    buildRows();
    const tree = $("#tree"), at = rows.findIndex((r) => r.ptr === ptr);
    $("#spacer").style.height = rows.length * ROW + "px";
    if (reveal && at >= 0 && (at * ROW < tree.scrollTop || (at + 1) * ROW > tree.scrollTop + tree.clientHeight)) tree.scrollTop = Math.max(0, at * ROW - tree.clientHeight / 2);
    paintRows();
  }
  inspector();
}
function findInfo() { $("#found").textContent = find.error || (find.q ? (hits.length ? (hitAt >= 0 ? num(hitAt + 1) + " of " : "") + plural(hits.length, "match", "matches") : "No matches") : ""); }
function step(by) { if (!hits.length) return; hitAt = (hitAt + by + hits.length) % hits.length; select(hits[hitAt]); findInfo(); }

const VIEW = {};
VIEW.tree = () => {
  work.innerHTML = '<div class="bar"><input type="search" id="find" class="grow" placeholder="Search keys and values" aria-label="Search the tree" value="' + esc(find.q) + '">' + seg("scope", [["all", "All"], ["keys", "Keys"], ["values", "Values"]], find.scope) +
    '<label class="check"><input type="checkbox" id="regex"' + (find.regex ? " checked" : "") + '>Regex</label><label class="check"><input type="checkbox" id="only"' + (find.only ? " checked" : "") + '>Matches only</label><span class="dim" id="found" role="status"></span></div>' +
    '<div class="bar"><button type="button" class="btn" data-act="prev">Previous match</button><button type="button" class="btn" data-act="next">Next match</button><span class="grow"></span><button type="button" class="btn" data-act="level" data-n="1">Collapse all</button><button type="button" class="btn" data-act="level" data-n="3">3 levels</button><button type="button" class="btn" data-act="level" data-n="999">Expand all</button></div>' +
    '<div class="tree" id="tree" role="tree" tabindex="0" aria-label="JSON tree"><div id="spacer"></div><div class="rows" id="rows"></div></div>';
  $("#tree").addEventListener("scroll", paintRows, { passive: true });
  $("#find").addEventListener("input", (e) => { find.q = e.target.value; searchAgain(); });
  $("#find").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } if (e.key === "Escape") { find.q = e.target.value = ""; searchAgain(); } });
  $("#regex").addEventListener("change", (e) => { find.regex = e.target.checked; searchAgain(); });
  $("#only").addEventListener("change", (e) => { find.only = e.target.checked; searchAgain(); });
  buildRows(); paintRows(); findInfo();
};
function searchAgain() {
  refind();
  const d = doc();
  if (find.only) for (const h of hits) for (let p = h; p;) { p = p.slice(0, p.lastIndexOf("/")); d.open.add(p); }
  buildRows();
  if (hits.length) step(1); else { paintRows(); findInfo(); }
}

/* ---------- Table ---------- */

VIEW.table = () => {
  const d = doc(), lists = core.findTables(d.value);
  if (!lists.length) { work.innerHTML = empty("No table here", "The table view needs an array of objects somewhere in the response."); return; }
  const names = lists.map((l) => core.pointer(l.path));
  if (!names.includes(table.path)) { table.path = names[0]; table.sort = ""; table.shown = PAGE; }
  work.innerHTML = '<div class="bar"><select id="tpath" aria-label="Array">' + lists.map((l, i) => '<option value="' + esc(names[i]) + '"' + (names[i] === table.path ? " selected" : "") + ">" + esc(core.pathText(l.path)) + " (" + plural(l.rows, "row") + ")</option>").join("") + '</select><input type="search" id="tfind" class="grow" placeholder="Filter rows" aria-label="Filter rows" value="' + esc(table.q) + '"><button type="button" class="btn" data-act="csv">Export CSV</button></div><div class="view" id="out" tabindex="0"></div>';
  $("#tpath").addEventListener("change", (e) => { Object.assign(table, { path: e.target.value, sort: "", shown: PAGE }); paintTable(); });
  $("#tfind").addEventListener("input", (e) => { table.q = e.target.value; table.shown = PAGE; paintTable(); });
  paintTable();
};
function tableRows() {
  const d = doc(), path = segmentsOf(table.path, d.value), t = core.toTable(core.get(d.value, path));
  let list = t.rows.map((r, i) => ({ r, i }));
  const q = table.q.toLowerCase();
  if (q) list = list.filter(({ r }) => t.columns.some((c) => core.cellText(r[c]).toLowerCase().includes(q)));
  if (table.sort) list.sort((a, b) => { const x = a.r[table.sort], y = b.r[table.sort]; if (x == null || y == null) return (x == null) - (y == null); return table.dir * (typeof x === "number" && typeof y === "number" ? x - y : core.cellText(x).localeCompare(core.cellText(y), "en", { numeric: true })); });
  return { columns: t.columns, list };
}
function paintTable() {
  const { columns, list } = tableRows(), limit = unlocked() ? table.shown : FREE_ROWS;
  $("#out").innerHTML = "<table><thead><tr><th><span>#</span></th>" + columns.map((c) => '<th aria-sort="' + (c === table.sort ? (table.dir > 0 ? "ascending" : "descending") : "none") + '"><button type="button" data-sort="' + esc(c) + '">' + esc(c) + (c === table.sort ? (table.dir > 0 ? " ↑" : " ↓") : "") + "</button></th>").join("") + "</tr></thead><tbody>" +
    list.slice(0, limit).map(({ r, i }) => '<tr data-p="' + esc(table.path + "/" + i) + '"><td class="dim">' + i + "</td>" + columns.map((c) => { const v = r[c]; return v === undefined ? "<td></td>" : '<td class="t-' + core.typeOf(v) + (typeof v === "number" ? " num" : "") + '" title="' + esc(show(v, 300)) + '">' + esc(v === null ? "null" : core.cellText(v).slice(0, 200)) + "</td>"; }).join("") + "</tr>").join("") + "</tbody></table>" +
    (!list.length ? empty("No rows match", "Try a different filter.") : "") +
    (list.length > limit ? (unlocked() ? '<p class="pad"><button type="button" class="btn" data-act="more">Show ' + num(Math.min(PAGE, list.length - limit)) + " more of " + num(list.length - limit) + "</button></p>" : locked(num(list.length - limit) + " more rows", "Pro shows every row and exports the table as CSV.")) : "");
}

/* ---------- JSONPath ---------- */

VIEW.query = () => {
  const examples = ["$..email", "$.data[0:5].id", "$.data[*].items[?(@.quantity >= 3)]", "$.data[?(@.items.length > 2)].reference", "$.data[?(!@.tracking)].status"];
  work.innerHTML = '<div class="form"><div class="line"><input type="text" id="jp" class="mono grow" spellcheck="false" aria-label="JSONPath expression" value="' + esc(query.text) + '"><button type="button" class="btn" data-act="q-copy">Copy results</button><button type="button" class="btn" data-act="q-save">Download</button></div><div class="chips" aria-label="Examples">' + examples.map((x) => '<button type="button" data-q="' + esc(x) + '">' + esc(x) + "</button>").join("") + '</div></div><div class="view" id="out" tabindex="0"></div>';
  $("#jp").addEventListener("input", (e) => { query.text = e.target.value; paintQuery(); });
  paintQuery();
};
function runQuery() { return core.query(doc().value, query.text); }
function paintQuery() {
  const out = $("#out");
  let found;
  try { found = runQuery(); } catch (e) { out.innerHTML = '<p class="pad bad">' + esc(e.message) + "</p>"; return; }
  const limit = unlocked() ? 1000 : 3;
  out.innerHTML = '<div class="counts"><span><b>' + num(found.length) + "</b> " + (found.length === 1 ? "result" : "results") + "</span></div>" + (found.length ? "<table><thead><tr><th><span>Path</span></th><th><span>Value</span></th></tr></thead><tbody>" + found.slice(0, limit).map((f) => '<tr data-p="' + esc(core.pointer(f.path)) + '"><td>' + esc(core.pathText(f.path)) + '</td><td class="t-' + core.typeOf(f.value) + '">' + esc(show(f.value, 220)) + "</td></tr>").join("") + "</tbody></table>" : empty("Nothing matched", "Check the property names, or try one of the examples.")) +
    (found.length > limit ? (unlocked() ? '<p class="pad dim">Showing the first 1,000. Download to get them all.</p>' : locked("See all " + num(found.length) + " results", "Pro shows every JSONPath result, and copies or downloads them as JSON.")) : "");
}

/* ---------- Diff ---------- */

const changes = () => core.diff(docs.a.value, docs.b.value, { arrayKey: compare.arrayKey.trim(), ignore: compare.ignore.split(",").map((s) => s.trim()).filter(Boolean) });
VIEW.diff = () => {
  if (!docs.a.ok || !docs.b.ok) {
    const missing = docs.a.ok ? "b" : "a";
    work.innerHTML = empty("Load two responses to compare", "Response " + missing.toUpperCase() + (docs[missing].error ? " is not readable: " + docs[missing].error.message : " is empty. Paste it on the left, or compare the two sample versions."), '<button type="button" class="btn" data-act="sample-diff">Compare the sample versions</button>');
    return;
  }
  work.innerHTML = '<div class="bar"><label class="check">Match array items by <input type="text" id="akey" size="8" class="mono" placeholder="position" value="' + esc(compare.arrayKey) + '"></label><label class="check grow">Ignore keys <input type="text" id="ignore" class="mono grow" placeholder="request_id, timestamp" value="' + esc(compare.ignore) + '"></label></div><div class="bar">' + seg("op", [["all", "All"], ["changed", "Changed"], ["added", "Added"], ["removed", "Removed"]], compare.op) + '<span class="grow"></span><button type="button" class="btn" data-act="patch">Copy JSON Patch</button><button type="button" class="btn" data-act="diff-report">Save report</button></div><div class="view" id="out" tabindex="0"></div>';
  $("#akey").addEventListener("input", (e) => { compare.arrayKey = e.target.value; paintDiff(); });
  $("#ignore").addEventListener("input", (e) => { compare.ignore = e.target.value; paintDiff(); });
  paintDiff();
};
function paintDiff() {
  const all = changes(), count = (op) => all.filter((c) => c.op === op).length, list = compare.op === "all" ? all : all.filter((c) => c.op === compare.op), limit = unlocked() ? 2000 : FREE_CHANGES;
  const typed = all.filter((c) => c.typeChanged).length;
  $("#out").innerHTML = '<div class="counts"><span><b>' + num(count("changed")) + '</b><span class="op op-changed">changed</span></span><span><b>' + num(count("added")) + '</b><span class="op op-added">added</span></span><span><b>' + num(count("removed")) + '</b><span class="op op-removed">removed</span></span>' + (typed ? '<span class="bad">' + plural(typed, "type change") + "</span>" : "") + "</div>" +
    (list.length ? '<table class="fit"><thead><tr><th><span>Change</span></th><th><span>Path</span></th><th><span>Response A</span></th><th><span>Response B</span></th></tr></thead><tbody>' + list.slice(0, limit).map((c) => '<tr data-d="' + all.indexOf(c) + '"><td class="op op-' + c.op + '">' + c.op + (c.typeChanged ? " type" : "") + "</td><td>" + esc(core.pathText(c.path)) + '</td><td class="' + (c.op === "added" ? "" : "was") + '">' + (c.op === "added" ? "" : esc(show(c.before, 90))) + '</td><td class="' + (c.op === "removed" ? "" : "now") + '">' + (c.op === "removed" ? "" : esc(show(c.after, 90))) + "</td></tr>").join("") + "</tbody></table>" : empty(all.length ? "No changes of this kind" : "The responses match", all.length ? "Pick another filter to see the rest." : "Nothing differs with the current matching and ignore settings.")) +
    (list.length > limit ? (unlocked() ? '<p class="pad dim">Showing the first 2,000. The report has all of them.</p>' : locked(num(list.length - limit) + " more changes", "Pro lists every change, copies an RFC 6902 JSON Patch and saves a Markdown report.")) : "");
}
function diffReport() {
  const all = changes(), cell = (v) => "`" + show(v, 120).replace(/`/g, "'").replace(/\|/g, "\\|") + "`";
  return "# Response diff\n\n- Response A: " + (docs.a.name || "untitled") + "\n- Response B: " + (docs.b.name || "untitled") + "\n- Array matching: " + (compare.arrayKey ? "by " + compare.arrayKey : "by position") + (compare.ignore.trim() ? "\n- Ignored keys: " + compare.ignore : "") + "\n- Changes: " + all.length + "\n\n| Change | Path | Before | After |\n| --- | --- | --- | --- |\n" + all.map((c) => "| " + c.op + " | " + cell(core.pathText(c.path)).replace(/"/g, '"') + " | " + (c.op === "added" ? "" : cell(c.before)) + " | " + (c.op === "removed" ? "" : cell(c.after)) + " |").join("\n") + "\n";
}

/* ---------- Schema and types ---------- */

const makeSchema = () => core.inferSchema(doc().value, { title: "ApiResponse", ...schema });
const codeBlock = (text, title, note) => {
  if (unlocked()) return '<pre class="code">' + esc(text) + "</pre>";
  const lines = text.split("\n");
  return '<pre class="code">' + esc(lines.slice(0, FREE_LINES).join("\n")) + "</pre>" + (lines.length > FREE_LINES ? locked(title, note) : "");
};
VIEW.schema = () => {
  const other = slot === "a" ? "b" : "a";
  work.innerHTML = '<div class="bar"><label class="check"><input type="checkbox" id="enums"' + (schema.enums ? " checked" : "") + '>Detect enums</label><label class="check"><input type="checkbox" id="closed"' + (schema.closed ? " checked" : "") + '>Reject unknown keys</label><span class="grow"></span><button type="button" class="btn" data-act="check"' + (docs[other].ok ? "" : ' disabled title="Load Response ' + other.toUpperCase() + ' first"') + ">Validate Response " + other.toUpperCase() + '</button><button type="button" class="btn" data-act="s-copy">Copy</button><button type="button" class="btn" data-act="s-save">Download</button></div><div class="view" id="out" tabindex="0"></div>';
  $("#enums").addEventListener("change", (e) => { schema.enums = e.target.checked; paintSchema(); });
  $("#closed").addEventListener("change", (e) => { schema.closed = e.target.checked; paintSchema(); });
  paintSchema();
};
function paintSchema() { const text = JSON.stringify(makeSchema(), null, 2); $("#out").innerHTML = codeBlock(text, plural(text.split("\n").length, "line") + " of JSON Schema", "Pro shows the whole draft 2020-12 schema and validates the other response against it."); }
function paintCheck() {
  const other = slot === "a" ? "b" : "a", errors = core.validate(makeSchema(), docs[other].value);
  $("#out").innerHTML = '<div class="counts"><span class="' + (errors.length ? "bad" : "good") + '"><b>' + num(errors.length) + "</b> " + (errors.length === 1 ? "problem" : "problems") + '</span><span class="dim">Response ' + other.toUpperCase() + " checked against the schema of Response " + slot.toUpperCase() + '</span><button type="button" class="btn" data-act="s-back">Back to schema</button></div>' + (errors.length ? "<table><thead><tr><th><span>Path</span></th><th><span>Problem</span></th></tr></thead><tbody>" + errors.slice(0, 1000).map((e) => "<tr><td>" + esc(core.pathText(e.path)) + '</td><td class="wrap">' + esc(e.message) + "</td></tr>").join("") + "</tbody></table>" : empty("Response " + other.toUpperCase() + " fits the schema", "Every property has an expected type and nothing required is missing."));
}
const makeTypes = () => core.generateTypes(core.inferSchema(doc().value, { enums: true }), types.lang, types.root.trim() || "ApiResponse");
VIEW.types = () => {
  work.innerHTML = '<div class="bar">' + seg("lang", core.TYPE_LANGUAGES.map((l) => [l.id, l.label]), types.lang) + '<label class="check">Root type <input type="text" id="root" class="mono" size="14" value="' + esc(types.root) + '"></label><span class="grow"></span><button type="button" class="btn" data-act="t-copy">Copy</button><button type="button" class="btn" data-act="t-save">Download</button></div><div class="view" id="out" tabindex="0"></div>';
  $("#root").addEventListener("input", (e) => { types.root = e.target.value; paintTypes(); });
  paintTypes();
};
function paintTypes() { const text = makeTypes(); $("#out").innerHTML = codeBlock(text, "Full type definitions", "Pro generates every model in TypeScript, Go and Python from the loaded response."); }

/* ---------- Request ---------- */

const headerList = () => request.headers.split("\n").map((l) => { const i = l.indexOf(":"); return i < 1 ? null : { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() }; }).filter(Boolean);
const makeSnippet = () => core.snippet(request.lang, { method: request.method, url: request.url, headers: headerList(), body: request.body, path: doc().ok ? segmentsOf(doc().sel, doc().value) : null, typeName: types.root.trim() || "ApiResponse" });
VIEW.request = () => {
  const lock = unlocked() ? "" : " (Pro)";
  work.innerHTML = '<div class="view"><div class="form"><div class="line"><select id="method" aria-label="Method">' + ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => "<option" + (m === request.method ? " selected" : "") + ">" + m + "</option>").join("") + '</select><input type="url" id="url" class="mono grow" aria-label="URL" spellcheck="false" value="' + esc(request.url) + '"><button type="button" class="btn primary" data-act="send"' + (request.busy ? " disabled" : "") + ">" + (request.busy ? "Sending" : "Send" + lock) + '</button></div><label>Headers, one per line<textarea id="headers" class="field" spellcheck="false">' + esc(request.headers) + "</textarea></label>" + (request.method === "GET" ? "" : '<label>Body<textarea id="body" class="field" spellcheck="false">' + esc(request.body) + "</textarea></label>") + '<div class="line" style="align-items:center;flex-wrap:wrap"><span>Load the reply into</span>' + seg("into", [["a", "Response A"], ["b", "Response B"]], request.into) + '</div><p class="' + (request.error ? "bad" : "dim") + '" role="status">' + esc(request.error || "The request goes straight from this browser to the URL, so the server has to allow cross-origin requests.") + '</p></div><div class="bar">' + seg("snip", core.SNIPPETS.map((s) => [s.id, s.label]), request.lang) + '<span class="grow"></span><button type="button" class="btn" data-act="snip-copy">Copy</button></div><div id="out"></div></div>';
  $("#method").addEventListener("change", (e) => { request.method = e.target.value; VIEW.request(); });
  for (const id of ["url", "headers", "body"]) $("#" + id)?.addEventListener("input", (e) => { request[id] = e.target.value; paintSnippet(); });
  paintSnippet();
};
function paintSnippet() {
  $("#out").innerHTML = unlocked() || request.lang === "curl" ? '<pre class="code">' + esc(makeSnippet()) + "</pre>" : locked("Code for " + core.SNIPPETS.find((s) => s.id === request.lang).label, "Pro writes request code in JavaScript, TypeScript, Python and Go, including the line that reads your selected node.");
}
async function send() {
  if (!pro.requirePro("Sending live requests")) return;
  let url;
  try { url = new URL(request.url); } catch { request.error = "Enter a full URL, starting with https://"; VIEW.request(); return; }
  Object.assign(request, { busy: true, error: "" });
  VIEW.request();
  const target = request.into, started = performance.now(), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
  try {
    const res = await fetch(url, { method: request.method, headers: headerList().map((h) => [h.name, h.value]), body: request.method === "GET" || !request.body ? undefined : request.body, signal: stop.signal });
    const text = await res.text(), ms = Math.round(performance.now() - started);
    load(target, text, url.host + url.pathname, { status: (res.status + " " + res.statusText).trim(), ms, headers: [...res.headers] });
    docs[target].method = request.method;
    slot = target; syncEditor(); refind();
    toast(res.status + " in " + ms + " ms, loaded into Response " + target.toUpperCase());
    request.busy = false;
    if (view === "request" && docs[target].ok) view = "tree";
  } catch (e) {
    request.error = e.name === "AbortError" ? "No reply after 30 seconds." : "The browser could not read a reply. The server may be unreachable or may not allow cross-origin requests. Run the cURL command instead and paste the result.";
  } finally { clearTimeout(timer); request.busy = false; render(); }
}

/* ---------- Actions ---------- */

const need = (what, run) => { if (pro.requirePro(what)) run(); };
const fileBase = () => (doc().name || "response").replace(/\.json$/i, "").replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "response";
const setView = (v) => { view = v; render(); };
const ACT = {
  unlock: () => pro.open(),
  prev: () => step(-1),
  next: () => step(1),
  level: (b) => { openLevels(doc(), Number(b.dataset.n)); doc().sel = ""; buildRows(); $("#tree").scrollTop = 0; paintRows(); inspector(); },
  more: () => { table.shown += PAGE; paintTable(); },
  csv: () => need("CSV export", () => { const { columns, list } = tableRows(); download(fileBase() + ".csv", core.toCsv({ columns, rows: list.map((x) => x.r) }), "text/csv"); toast(plural(list.length, "row") + " exported"); }),
  "q-copy": () => need("Copying JSONPath results", () => { try { copy(JSON.stringify(runQuery().map((f) => f.value), null, 2), "Results"); } catch (e) { toast(e.message); } }),
  "q-save": () => need("Downloading JSONPath results", () => { try { download("jsonpath-results.json", JSON.stringify(runQuery().map((f) => ({ path: core.pathText(f.path), value: f.value })), null, 2)); } catch (e) { toast(e.message); } }),
  patch: () => need("JSON Patch", () => copy(JSON.stringify(core.jsonPatch(docs.a.value, docs.b.value), null, 2), "JSON Patch")),
  "diff-report": () => need("Diff reports", () => download("response-diff.md", diffReport(), "text/markdown")),
  "sample-diff": () => { const [a, b] = ["orders-v1", "orders-v2"].map((id) => samples.find((s) => s.id === id)); load("a", a.text, a.label); load("b", b.text, b.label); syncEditor(); refind(); render(); },
  check: () => need("Schema validation", paintCheck),
  "s-back": paintSchema,
  "s-copy": () => need("JSON Schema", () => copy(JSON.stringify(makeSchema(), null, 2), "Schema")),
  "s-save": () => need("JSON Schema", () => download(fileBase() + ".schema.json", JSON.stringify(makeSchema(), null, 2) + "\n")),
  "t-copy": () => need("Type generation", () => copy(makeTypes(), "Types")),
  "t-save": () => need("Type generation", () => download("types." + core.TYPE_LANGUAGES.find((l) => l.id === types.lang).ext, makeTypes(), "text/plain")),
  "snip-copy": () => { if (request.lang === "curl" || pro.requirePro("Request code")) copy(makeSnippet(), "Request code"); },
  send,
  "goto-error": () => { const e = doc().error; editor.focus(); editor.setSelectionRange(e.offset, e.offset + 1); editor.scrollTop = Math.max(0, (e.line - 6) * 19); },
};
const SET = {
  scope: (v) => { find.scope = v; VIEW.tree(); searchAgain(); },
  op: (v) => { compare.op = v; VIEW.diff(); },
  lang: (v) => { types.lang = v; VIEW.types(); },
  into: (v) => { request.into = v; VIEW.request(); },
  snip: (v) => { request.lang = v; VIEW.request(); },
};

document.addEventListener("click", (e) => {
  const b = e.target.closest("button, [data-i], tr[data-p], tr[data-d]");
  if (!b) return;
  const s = b.dataset;
  if (s.act) ACT[s.act](b);
  else if (s.view) setView(s.view);
  else if (s.slot) { slot = s.slot; table.path = null; syncEditor(); refind(); render(); }
  else if (s.set) SET[s.set](s.value);
  else if (s.sort !== undefined) { table.dir = table.sort === s.sort ? -table.dir : 1; table.sort = s.sort; paintTable(); }
  else if (s.q) { query.text = $("#jp").value = s.q; paintQuery(); }
  else if (s.copy) {
    const d = doc(), path = segmentsOf(d.sel, d.value), v = core.get(d.value, path);
    if (s.copy === "path") copy(core.pathText(path), "JSONPath");
    if (s.copy === "ptr") copy(core.pointer(path), "Pointer");
    if (s.copy === "js") copy(core.accessor(path), "Accessor");
    if (s.copy === "value") copy(d.raw.get(d.sel) || (typeof v === "string" ? v : JSON.stringify(v, null, 2)), "Value");
  } else if (s.i !== undefined) {
    const r = rows[s.i], d = doc();
    if (r.v !== null && typeof r.v === "object" && (e.target.closest(".tw") || r.ptr === d.sel)) { if (!d.open.delete(r.ptr)) d.open.add(r.ptr); }
    select(r.ptr, false);
  } else if (s.p !== undefined) { doc().sel = s.p; inspector(); for (const r of document.querySelectorAll("tr.sel")) r.classList.remove("sel"); b.classList.add("sel"); }
  else if (s.d !== undefined) {
    const c = changes()[s.d], side = c.op === "added" ? "b" : "a", path = resolve(c.path, docs[side].value);
    if (path) { slot = side; syncEditor(); refind(); view = "tree"; render(); select(core.pointer(path)); }
  }
});
work.addEventListener("dblclick", (e) => { if (e.target.closest("tr[data-p]")) { const p = doc().sel; setView("tree"); select(p); } });

function treeKey(e) {
  const d = doc(), at = rows.findIndex((r) => r.ptr === d.sel), r = rows[at];
  const go = (i) => { if (rows[i]) select(rows[i].ptr); };
  const box = r && r.v !== null && typeof r.v === "object";
  if (e.key === "ArrowDown") go(at + 1);
  else if (e.key === "ArrowUp") go(at - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(rows.length - 1);
  else if (e.key === "ArrowRight" && box) { if (d.open.has(r.ptr)) go(at + 1); else { d.open.add(r.ptr); select(r.ptr); } }
  else if (e.key === "ArrowLeft" && r) { if (box && d.open.has(r.ptr)) { d.open.delete(r.ptr); select(r.ptr); } else if (r.ptr) select(r.ptr.slice(0, r.ptr.lastIndexOf("/"))); }
  else return;
  e.preventDefault();
}
document.addEventListener("keydown", (e) => {
  if (e.altKey && /^Digit[1-7]$/.test(e.code)) { e.preventDefault(); setView(VIEWS[e.code.slice(5) - 1][0]); return; }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); reformat(2); return; }
  if (e.target.id === "tree") treeKey(e);
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector("dialog[open]") || e.target.closest?.(".cfp-overlay")) return;
  if (e.key === "/") { e.preventDefault(); if (view !== "tree") setView("tree"); $("#find")?.focus(); }
  if (e.key === "?") $("#help").showModal();
  if (e.key.toLowerCase() === "p" && doc().ok) copy(core.pathText(segmentsOf(doc().sel, doc().value)), "JSONPath");
});

/* ---------- Source pane ---------- */

let typing;
editor.addEventListener("input", () => {
  gutter();
  clearTimeout(typing);
  typing = setTimeout(() => {
    const d = doc(), fresh = !d.ok && !d.error;
    d.text = editor.value; d.http = null;
    if (!d.name || fresh) d.name = "pasted";
    analyse(d);
    if (fresh || d.open.size < 1) openLevels(d, 2);
    refind(); render();
  }, 220);
});
editor.addEventListener("scroll", gutter, { passive: true });
function reformat(indent) {
  const d = doc();
  if (!d.ok) { toast(d.error ? "Fix the JSON error first" : "Nothing to format"); return; }
  d.text = core.formatText(d.text, indent);
  analyse(d); syncEditor(); render();
}
$("#formatBtn").addEventListener("click", () => reformat(2));
$("#minifyBtn").addEventListener("click", () => reformat(0));
$("#saveBtn").addEventListener("click", () => { if (doc().text) download(fileBase() + ".json", doc().text); else toast("Nothing to save"); });
$("#clearBtn").addEventListener("click", () => { docs[slot] = blank(); syncEditor(); refind(); render(); editor.focus(); });
$("#openBtn").addEventListener("click", () => $("#file").click());
async function openFile(file) { if (!file) return; load(slot, await file.text(), file.name); syncEditor(); refind(); render(); }
$("#file").addEventListener("change", (e) => { openFile(e.target.files[0]); e.target.value = ""; });
const drop = $("#drop");
for (const type of ["dragover", "dragleave", "drop"]) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.toggle("over", type === "dragover"); if (type === "drop") openFile(e.dataTransfer.files[0]); });
$("#sample").addEventListener("change", (e) => {
  const s = samples.find((x) => x.id === e.target.value);
  e.target.value = "";
  if (!s) return;
  load(slot, s.text, s.label);
  request.url = s.url;
  syncEditor(); refind(); render();
});

/* ---------- Start ---------- */

const root = document.documentElement;
const themeLabel = () => { $("#themeBtn").textContent = root.dataset.theme === "dark" ? "Light theme" : "Dark theme"; $('meta[name="theme-color"]').content = root.dataset.theme === "dark" ? "#111416" : "#ffffff"; };
$("#themeBtn").addEventListener("click", () => { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; try { localStorage.setItem("jti.theme", root.dataset.theme); } catch {} themeLabel(); });
$("#helpBtn").addEventListener("click", () => $("#help").showModal());
themeLabel();
new ResizeObserver(() => { if (view === "tree") paintRows(); }).observe(work);

try { samples = (await (await fetch("data/samples.json")).json()).samples; } catch { toast("The samples could not be loaded"); }
$("#sample").innerHTML = '<option value="">Load a sample</option>' + samples.map((s) => '<option value="' + s.id + '" title="' + esc(s.note) + '">' + esc(s.label) + "</option>").join("");
if (samples.length) load("a", samples[0].text, samples[0].label);
syncEditor();
render();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
