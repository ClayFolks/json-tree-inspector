// Made by Farbod Yekta.

// Package engine measures, compares and describes JSON documents. It gives the same
// results as web/core.js, which tests/vectors.json checks for both.
package engine

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type object = map[string]any

// Decode reads exactly one JSON value and keeps numbers as written.
func Decode(r io.Reader) (any, error) {
	d := json.NewDecoder(r)
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, err
	}
	if _, err := d.Token(); !errors.Is(err, io.EOF) {
		return nil, errors.New("unexpected content after the JSON value")
	}
	return v, nil
}

func typeOf(v any) string {
	switch v.(type) {
	case nil:
		return "null"
	case bool:
		return "boolean"
	case json.Number:
		return "number"
	case string:
		return "string"
	case []any:
		return "array"
	}
	return "object"
}

func keys(o object) []string {
	out := make([]string, 0, len(o))
	for k := range o {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// Encode writes compact JSON without escaping HTML characters.
func Encode(v any) string {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return "null"
	}
	return strings.TrimSuffix(b.String(), "\n")
}

var ident = regexp.MustCompile("^[A-Za-z_$][A-Za-z0-9_$]*$")

func child(path, key string) string {
	if ident.MatchString(key) {
		return path + "." + key
	}
	return path + "[" + Encode(key) + "]"
}
func index(path string, i int) string { return path + "[" + strconv.Itoa(i) + "]" }

// Summary counts the nodes in a document.
type Summary struct {
	Nodes      int            `json:"nodes"`
	Depth      int            `json:"depth"`
	UniqueKeys int            `json:"uniqueKeys"`
	Types      map[string]int `json:"types"`
}

// Stats counts nodes, types, distinct property names and the deepest level.
func Stats(v any) Summary {
	s := Summary{Types: map[string]int{"object": 0, "array": 0, "string": 0, "number": 0, "boolean": 0, "null": 0}}
	names := map[string]bool{}
	var walk func(any, int)
	walk = func(v any, depth int) {
		s.Nodes++
		s.Types[typeOf(v)]++
		if depth > s.Depth {
			s.Depth = depth
		}
		switch t := v.(type) {
		case object:
			for k, x := range t {
				names[k] = true
				walk(x, depth+1)
			}
		case []any:
			for _, x := range t {
				walk(x, depth+1)
			}
		}
	}
	walk(v, 0)
	s.UniqueKeys = len(names)
	return s
}

func equal(a, b any) bool {
	if typeOf(a) != typeOf(b) {
		return false
	}
	switch x := a.(type) {
	case json.Number:
		y := b.(json.Number)
		if x == y {
			return true
		}
		m, e1 := x.Float64()
		n, e2 := y.Float64()
		return e1 == nil && e2 == nil && m == n
	case []any:
		y := b.([]any)
		if len(x) != len(y) {
			return false
		}
		for i := range x {
			if !equal(x[i], y[i]) {
				return false
			}
		}
		return true
	case object:
		y := b.(object)
		if len(x) != len(y) {
			return false
		}
		for k, v := range x {
			w, ok := y[k]
			if !ok || !equal(v, w) {
				return false
			}
		}
		return true
	}
	return a == b
}

// Change is one difference between two documents. Before is unset for additions and After for removals.
type Change struct {
	Op          string
	Path        string
	Before      any
	After       any
	TypeChanged bool
}

// MarshalJSON leaves out the side that does not exist, so a null value stays visible.
func (c Change) MarshalJSON() ([]byte, error) {
	out := object{"op": c.Op, "path": c.Path}
	if c.Op != "added" {
		out["before"] = c.Before
	}
	if c.Op != "removed" {
		out["after"] = c.After
	}
	if c.Op == "changed" {
		out["typeChanged"] = c.TypeChanged
	}
	return []byte(Encode(out)), nil
}

// Options controls how Diff matches array items and which property names it skips.
type Options struct {
	ArrayKey string
	Ignore   []string
}

func keyed(list []any, key string) (map[string]any, []string) {
	if key == "" {
		return nil, nil
	}
	out, order := map[string]any{}, []string{}
	for _, item := range list {
		o, ok := item.(object)
		if !ok {
			return nil, nil
		}
		id, ok := o[key]
		if t := typeOf(id); !ok || t == "object" || t == "array" || t == "null" {
			return nil, nil
		}
		text := Encode(id)
		if _, repeated := out[text]; repeated {
			return nil, nil
		}
		out[text] = item
		order = append(order, text)
	}
	return out, order
}

// Diff lists what changed from a to b, sorted by path.
func Diff(a, b any, opt Options) []Change {
	out := []Change{}
	skip := map[string]bool{}
	for _, k := range opt.Ignore {
		skip[k] = true
	}
	var walk func(x, y any, path string)
	walk = func(x, y any, path string) {
		if m, ok := x.(object); ok {
			if n, ok := y.(object); ok {
				for _, k := range keys(m) {
					if skip[k] {
						continue
					}
					if v, ok := n[k]; ok {
						walk(m[k], v, child(path, k))
					} else {
						out = append(out, Change{Op: "removed", Path: child(path, k), Before: m[k]})
					}
				}
				for _, k := range keys(n) {
					if _, ok := m[k]; !ok && !skip[k] {
						out = append(out, Change{Op: "added", Path: child(path, k), After: n[k]})
					}
				}
				return
			}
		}
		if m, ok := x.([]any); ok {
			if n, ok := y.([]any); ok {
				mx, xs := keyed(m, opt.ArrayKey)
				my, ys := keyed(n, opt.ArrayKey)
				if mx != nil && my != nil {
					at := func(id string) string { return path + "[" + opt.ArrayKey + "=" + id + "]" }
					for _, id := range xs {
						if v, ok := my[id]; ok {
							walk(mx[id], v, at(id))
						} else {
							out = append(out, Change{Op: "removed", Path: at(id), Before: mx[id]})
						}
					}
					for _, id := range ys {
						if _, ok := mx[id]; !ok {
							out = append(out, Change{Op: "added", Path: at(id), After: my[id]})
						}
					}
					return
				}
				for i := 0; i < len(m) || i < len(n); i++ {
					switch {
					case i >= len(n):
						out = append(out, Change{Op: "removed", Path: index(path, i), Before: m[i]})
					case i >= len(m):
						out = append(out, Change{Op: "added", Path: index(path, i), After: n[i]})
					default:
						walk(m[i], n[i], index(path, i))
					}
				}
				return
			}
		}
		if !equal(x, y) {
			out = append(out, Change{Op: "changed", Path: path, Before: x, After: y, TypeChanged: typeOf(x) != typeOf(y)})
		}
	}
	walk(a, b, "$")
	sort.SliceStable(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out
}

const octet = "(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])"

var formats = []struct {
	name string
	re   *regexp.Regexp
}{
	{"date-time", regexp.MustCompile("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$")},
	{"date", regexp.MustCompile("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")},
	{"uuid", regexp.MustCompile("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")},
	{"email", regexp.MustCompile("^[^\\s@]+@[^\\s@]+[.][^\\s@]+$")},
	{"uri", regexp.MustCompile("^[a-z][a-z0-9+.-]*://[^\\s]+$")},
	{"ipv4", regexp.MustCompile("^(?:" + octet + "[.]){3}" + octet + "$")},
}

// Schema infers a draft 2020-12 JSON Schema, merging every array item.
func Schema(v any) map[string]any {
	out := infer([]any{v})
	out["$schema"] = "https://json-schema.org/draft/2020-12/schema"
	return out
}

func infer(samples []any) object {
	out, seen := object{}, map[string]bool{}
	text, items, objects := []string{}, []any{}, []object{}
	for _, s := range samples {
		t := typeOf(s)
		switch x := s.(type) {
		case json.Number:
			if f, err := x.Float64(); err == nil && f == math.Trunc(f) {
				t = "integer"
			}
		case string:
			text = append(text, x)
		case []any:
			items = append(items, x...)
		case object:
			objects = append(objects, x)
		}
		seen[t] = true
	}
	if seen["number"] {
		delete(seen, "integer")
	}
	types := []any{}
	for _, t := range []string{"null", "boolean", "integer", "number", "string", "array", "object"} {
		if seen[t] {
			types = append(types, t)
		}
	}
	if len(types) == 1 {
		out["type"] = types[0]
	} else if len(types) > 1 {
		out["type"] = types
	}
	if len(text) > 0 {
		for _, f := range formats {
			all := true
			for _, s := range text {
				all = all && f.re.MatchString(s)
			}
			if all {
				out["format"] = f.name
				break
			}
		}
	}
	if len(items) > 0 {
		out["items"] = infer(items)
	}
	if len(objects) > 0 {
		fields := map[string][]any{}
		for _, o := range objects {
			for k, v := range o {
				fields[k] = append(fields[k], v)
			}
		}
		properties, required := object{}, []string{}
		for k, v := range fields {
			properties[k] = infer(v)
			if len(v) == len(objects) {
				required = append(required, k)
			}
		}
		out["properties"] = properties
		if len(required) > 0 {
			sort.Strings(required)
			list := make([]any, len(required))
			for i, k := range required {
				list[i] = k
			}
			out["required"] = list
		}
	}
	return out
}
