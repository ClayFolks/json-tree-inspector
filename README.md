# JSON Tree Inspector

A browser workbench for JSON API responses. Paste a response or open a file, search it as a tree or table, compare it with another version, and turn it into a schema, typed models or request code.

**Live app:** https://clayfolks.github.io/json-tree-inspector/

## Languages and tech stack

| Part | Built with |
| --- | --- |
| Web app (PWA) | HTML5, CSS3, JavaScript (ES modules), no build step |
| Mobile app | TypeScript, React Native (Expo) |
| Command-line stats, diff and schema tool | Go |
| Contract checker for builds, with JUnit output | Python |
| REST API | Node.js |
| Samples, schemas and test data | JSON, JSON Schema |

## What it does

- **Tree:** virtual scrolling for large files, search by key, value or regular expression, keyboard navigation, and one-click JSONPath, JSON Pointer and JavaScript paths
- **Parser:** exact line and column for errors, warnings for repeated keys, and 64-bit integers shown with every digit
- **Table:** any array of objects as a sortable, filterable table with nested columns and CSV export
- **JSONPath:** wildcards, slices, unions, recursive descent and filters such as `$.data[?(@.subtotal > 200)].id`
- **Diff:** match array items by position or by an ID, ignore noisy keys, flag type changes, copy an RFC 6902 JSON Patch or save a Markdown report
- **Schema:** draft 2020-12 JSON Schema with formats and enums, and validation of the second response against it
- **Types:** TypeScript interfaces, Go structs and Pydantic models
- **Request:** send a live request, or copy it as cURL, fetch, typed fetch, Python requests or Go

Pasted data stays in the browser. A live request goes straight from the browser to the URL you enter, so that server must allow cross-origin requests.

## Run it

```bash
npm start              # web app and REST API on http://localhost:3000
npm test
npm run test:go
npm run test:python
npm run sync           # after editing data/ or web/core.js
npm run vectors        # after changing engine behavior
```

The web app and REST API need Node 20 or newer and no packages.

### REST API (Node.js)

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/health` | |
| POST | `/api/inspect` | `{ "data": ... }` |
| POST | `/api/query` | `{ "data": ..., "path": "$..id" }` |
| POST | `/api/diff` | `{ "before": ..., "after": ..., "arrayKey": "id", "ignore": ["request_id"] }` |
| POST | `/api/schema` | `{ "data": ..., "enums": true, "closed": false }` |
| POST | `/api/validate` | `{ "data": ..., "schema": ... }` |
| POST | `/api/types` | `{ "data": ..., "language": "typescript", "name": "ApiResponse" }` |

`language` is `typescript`, `go` or `python`.

### Go command line

```bash
cd go
go run . stats response.json
go run . schema response.json
go run . diff -key id -ignore request_id,next -exit-code before.json after.json
```

### Python contract check

Standard library only. It exits with 1 when a response breaks the schema.

```bash
python3 python/contract_check.py schema.json response.json --junit report.xml
```

### Mobile app (Expo)

```bash
cd mobile
npm install
npm start
```

## Notes

- The Go diff and schema and the Python validator are tested against the JavaScript engine through `tests/vectors.json`.
- The validator covers common keywords: types, properties, items, enums, formats, number and length limits, patterns, local `$ref`, `allOf`, `anyOf` and `oneOf`. It does not fetch remote schemas.
- The sample orders, people and addresses are made up.

## Free and Pro

The free preview includes the tree, search, inspector, formatter, cURL snippets, files up to 256 KB, and short previews of the table, JSONPath, diff, schema and types. Pro unlocks full results, CSV and report export, JSON Patch, schema validation, live requests, the other snippets and larger files.

- [JSON Tree Inspector Pro Unlock, $4.99 on Payhip](https://payhip.com/b/re87N)
- [JSON Tree Inspector Pro Unlock, $4.99 on Ko-fi](https://ko-fi.com/s/04458d82c0)
- [ClayFolks Bundle 3 — 9 Pro Apps & Kits, $24.99 on Payhip](https://payhip.com/b/kYZSI) or [$24.99 on Ko-fi](https://ko-fi.com/s/345e9e7b12): includes JSON Tree Inspector Pro
- [$29.99 ClayFolks All-Access Pass](https://payhip.com/b/DQT94): unlocks Pro here and in the other ClayFolks Pro apps

To activate, click **Unlock Pro** in the app and paste your license key. The key is checked on your device.

## License

MIT. Copyright (c) 2026 ClayFolks.
