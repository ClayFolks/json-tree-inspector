// Made by Farbod Yekta.
package engine

import (
	"os"
	"sort"
	"strings"
	"testing"
)

func vectors(t *testing.T) map[string]any {
	f, err := os.Open("../../tests/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	v, err := Decode(f)
	if err != nil {
		t.Fatal(err)
	}
	return v.(map[string]any)
}

func TestMatchesJavaScript(t *testing.T) {
	for _, item := range vectors(t)["diff"].([]any) {
		c := item.(map[string]any)
		opt := Options{ArrayKey: c["arrayKey"].(string)}
		for _, k := range c["ignore"].([]any) {
			opt.Ignore = append(opt.Ignore, k.(string))
		}
		if got, want := Encode(Diff(c["before"], c["after"], opt)), Encode(c["changes"]); got != want {
			t.Errorf("diff %v\n got %s\nwant %s", c["name"], got, want)
		}
	}
	for _, item := range vectors(t)["documents"].([]any) {
		c := item.(map[string]any)
		if got, want := Encode(Stats(c["data"])), c["stats"]; !strings.HasPrefix(got, "{") || !equal(redecode(t, got), want) {
			t.Errorf("stats %v\n got %s\nwant %s", c["name"], got, Encode(want))
		}
		want := c["schema"]
		sortRequired(want)
		if got := Schema(c["data"]); !equal(redecode(t, Encode(got)), want) {
			t.Errorf("schema %v\n got %s\nwant %s", c["name"], Encode(got), Encode(want))
		}
	}
}

func redecode(t *testing.T, s string) any {
	v, err := Decode(strings.NewReader(s))
	if err != nil {
		t.Fatal(err)
	}
	return v
}

// The order of "required" has no meaning, so compare it sorted.
func sortRequired(v any) {
	if o, ok := v.(map[string]any); ok {
		if list, ok := o["required"].([]any); ok {
			sort.Slice(list, func(i, j int) bool { return list[i].(string) < list[j].(string) })
		}
		for _, x := range o {
			sortRequired(x)
		}
	}
}

func TestDecodeRejectsTrailingContent(t *testing.T) {
	for _, s := range []string{"{} {}", "[1,]", "", "01"} {
		if _, err := Decode(strings.NewReader(s)); err == nil {
			t.Errorf("%q should not decode", s)
		}
	}
}
