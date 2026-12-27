// Made by Farbod Yekta.
// JSON Tree Inspector REST API. Node 20+, no dependencies. Also serves the web app from web/.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../web/core.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "web");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
const LIMIT = 10 * 1024 * 1024;
const fail = (status, message) => Object.assign(new Error(message), { status });
const need = (body, ...keys) => { for (const k of keys) if (!Object.hasOwn(body, k)) throw fail(400, k + " is required."); };
const bad = (run) => { try { return run(); } catch (e) { throw fail(400, e.message); } };

const routes = {
  "GET /api/health": () => ({ ok: true }),
  "POST /api/inspect": (b) => { need(b, "data"); return { ...core.stats(b.data), tables: core.findTables(b.data).map((t) => ({ path: core.pathText(t.path), rows: t.rows })) }; },
  "POST /api/query": (b) => { need(b, "data", "path"); return bad(() => core.query(b.data, String(b.path))).map((r) => ({ path: core.pathText(r.path), value: r.value })); },
  "POST /api/diff": (b) => {
    need(b, "before", "after");
    const changes = core.diff(b.before, b.after, { arrayKey: b.arrayKey || "", ignore: Array.isArray(b.ignore) ? b.ignore : [] });
    return { changes: changes.map((c) => ({ ...c, path: core.pathText(c.path) })), patch: core.jsonPatch(b.before, b.after) };
  },
  "POST /api/schema": (b) => { need(b, "data"); return core.inferSchema(b.data, { title: b.title || "", enums: Boolean(b.enums), closed: Boolean(b.closed) }); },
  "POST /api/validate": (b) => { need(b, "data", "schema"); const errors = bad(() => core.validate(b.schema, b.data)); return { valid: !errors.length, errors: errors.map((e) => ({ path: core.pathText(e.path), message: e.message })) }; },
  "POST /api/types": (b) => {
    need(b, "data");
    const language = b.language || "typescript";
    if (!core.TYPE_LANGUAGES.some((l) => l.id === language)) throw fail(400, "language must be one of: " + core.TYPE_LANGUAGES.map((l) => l.id).join(", ") + ".");
    return { language, code: core.generateTypes(core.inferSchema(b.data, { enums: true }), language, b.name || "ApiResponse") };
  },
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMIT) throw fail(413, "Request body is over 10 MB.");
    chunks.push(chunk);
  }
  const { value } = bad(() => core.parse(Buffer.concat(chunks).toString("utf8")));
  if (core.typeOf(value) !== "object") throw fail(400, "Body must be a JSON object.");
  return value;
}

async function serveStatic(pathname, res) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { throw fail(400, "Bad path."); }
  const file = path.join(web, rel.endsWith("/") ? rel + "index.html" : rel);
  if (!file.startsWith(web + path.sep)) throw fail(404, "Not found.");
  const body = await readFile(file).catch(() => { throw fail(404, "Not found."); });
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }).end(body);
}

export const server = http.createServer(async (req, res) => {
  const send = (status, value) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" }).end(); return; }
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname.startsWith("/api/")) {
      const route = routes[req.method + " " + pathname];
      if (!route) throw Object.keys(routes).some((r) => r.endsWith(" " + pathname)) ? fail(405, "Method not allowed.") : fail(404, "Not found.");
      send(200, route(req.method === "POST" ? await readBody(req) : {}));
    } else if (req.method === "GET") await serveStatic(pathname, res);
    else throw fail(405, "Method not allowed.");
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(e.status || 500, { error: e.status ? e.message : "Internal error." });
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log("JSON Tree Inspector on http://localhost:" + port));
}
