# Made by Farbod Yekta.
"""Check saved API responses against a JSON Schema. Standard library only.

    python3 python/contract_check.py schema.json response.json [more.json ...]
    python3 python/contract_check.py schema.json response.json --junit report.xml

Exits with 1 when a response breaks the contract, so it can gate a build.
Covers the same keywords as web/core.js; tests/vectors.json checks both.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import unquote
from xml.etree import ElementTree as ET

OCTET = r"(?:25[0-5]|2[0-4]\d|1?\d?\d)"
FORMATS = {
    "date-time": r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)",
    "date": r"\d{4}-\d\d-\d\d",
    "uuid": r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}",
    "email": r"[^\s@]+@[^\s@]+\.[^\s@]+",
    "uri": r"[a-z][a-z0-9+.-]*://[^\s]+",
    "ipv4": rf"(?:{OCTET}\.){{3}}{OCTET}",
}
FORMATS = {name: re.compile(pattern, re.ASCII) for name, pattern in FORMATS.items()}
IDENT = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")


def type_of(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return {str: "string", list: "array", dict: "object"}[type(value)]


def same(a: Any, b: Any) -> bool:
    """JSON equality: 1 equals 1.0, but true never equals 1."""
    if type_of(a) != type_of(b):
        return False
    if isinstance(a, list):
        return len(a) == len(b) and all(map(same, a, b))
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    return a == b


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def child(path: str, key: str) -> str:
    return f"{path}.{key}" if IDENT.fullmatch(key) else f"{path}[{compact(key)}]"


def validate(schema: Any, value: Any) -> list[dict[str, str]]:
    """Return every broken rule as {"path", "message"}."""

    def resolve(ref: str) -> Any:
        node = schema
        for part in ref[1:].split("/")[1:]:
            part = unquote(part).replace("~1", "/").replace("~0", "~")
            node = node[int(part)] if isinstance(node, list) else node[part]
        return node

    def check(s: Any, v: Any, path: str) -> list[dict[str, str]]:
        found: list[dict[str, str]] = []

        def bad(message: str, at: str = path) -> None:
            found.append({"path": at, "message": message})

        if s is True:
            return found
        if s is False:
            bad("is not allowed here")
            return found
        if ref := s.get("$ref"):
            if not ref.startswith("#"):
                bad("uses a remote $ref, which is not supported")
                return found
            try:
                target = resolve(ref)
            except (KeyError, IndexError, ValueError, TypeError):
                bad(f"points to a missing $ref: {ref}")
            else:
                found += check(target, v, path)
        kind = type_of(v)
        if wanted := s.get("type"):
            allowed = [wanted] if isinstance(wanted, str) else wanted
            whole = kind == "number" and math.isfinite(v) and v == int(v)
            if kind not in allowed and not ("integer" in allowed and whole):
                bad(f"should be {' or '.join(allowed)}, got {kind}")
                return found
        if s.get("enum") and not any(same(e, v) for e in s["enum"]):
            bad(f"should be one of {compact(s['enum'])}")
        if "const" in s and not same(s["const"], v):
            bad(f"should equal {compact(s['const'])}")
        if kind == "string":
            if len(v) < s.get("minLength", 0):
                bad(f"should have at least {s['minLength']} characters")
            if len(v) > s.get("maxLength", math.inf):
                bad(f"should have at most {s['maxLength']} characters")
            if s.get("pattern") and not re.search(s["pattern"], v):
                bad(f"should match {s['pattern']}")
            rule = FORMATS.get(s.get("format", ""))
            if rule and not rule.fullmatch(v):
                bad(f"should be a valid {s['format']}")
        elif kind == "number":
            if v < s.get("minimum", -math.inf):
                bad(f"should be at least {s['minimum']}")
            if v > s.get("maximum", math.inf):
                bad(f"should be at most {s['maximum']}")
        elif kind == "array":
            if len(v) < s.get("minItems", 0):
                bad(f"should have at least {s['minItems']} items")
            if len(v) > s.get("maxItems", math.inf):
                bad(f"should have at most {s['maxItems']} items")
            for i, item in enumerate(v):
                found += check(s.get("items", True), item, f"{path}[{i}]")
        elif kind == "object":
            props = s.get("properties", {})
            for key in s.get("required", []):
                if key not in v:
                    bad("is required but missing", child(path, key))
            for key, item in v.items():
                found += check(props.get(key, s.get("additionalProperties", True)), item, child(path, key))
        for part in s.get("allOf", []):
            found += check(part, v, path)
        if s.get("anyOf") and not any(not check(p, v, path) for p in s["anyOf"]):
            bad("does not match any allowed shape")
        if s.get("oneOf") and sum(not check(p, v, path) for p in s["oneOf"]) != 1:
            bad("should match exactly one allowed shape")
        return found

    return check(schema, value, "$")


def junit(results: dict[str, list[dict[str, str]]]) -> ET.ElementTree:
    failed = sum(bool(errors) for errors in results.values())
    suite = ET.Element("testsuite", name="contract", tests=str(len(results)), failures=str(failed))
    for name, errors in results.items():
        case = ET.SubElement(suite, "testcase", classname="contract", name=name)
        if errors:
            node = ET.SubElement(case, "failure", message=f"{len(errors)} problems")
            node.text = "\n".join(f"{e['path']} {e['message']}" for e in errors)
    return ET.ElementTree(suite)


def main() -> int:
    parser = argparse.ArgumentParser(description="Check API responses against a JSON Schema.")
    parser.add_argument("schema", type=Path)
    parser.add_argument("responses", type=Path, nargs="+")
    parser.add_argument("--junit", type=Path, help="also write a JUnit XML report")
    parser.add_argument("--json", action="store_true", help="print the results as JSON")
    args = parser.parse_args()
    try:
        schema = json.loads(args.schema.read_text("utf-8"))
        results = {str(p): validate(schema, json.loads(p.read_text("utf-8"))) for p in args.responses}
    except (OSError, ValueError) as error:
        print(f"contract_check: {error}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(results, indent=2, ensure_ascii=False))
    else:
        for name, errors in results.items():
            print(f"{'FAIL' if errors else 'ok  '} {name}")
            for e in errors:
                print(f"     {e['path']} {e['message']}")
    if args.junit:
        junit(results).write(args.junit, encoding="utf-8", xml_declaration=True)
    return int(any(results.values()))


if __name__ == "__main__":
    sys.exit(main())
