// Made by Farbod Yekta.

// Command jti inspects and compares JSON files from the terminal or a build pipeline.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/ClayFolks/json-tree-inspector/go/engine"
)

const usage = `jti: inspect and compare JSON files

  jti stats  FILE
  jti schema FILE
  jti diff   [-key id] [-ignore a,b] [-json] [-exit-code] BEFORE AFTER

Use - to read a file from standard input.
`

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "jti:", err)
	os.Exit(2)
}

func load(name string) any {
	var r io.Reader = os.Stdin
	if name != "-" {
		f, err := os.Open(name)
		if err != nil {
			fatal(err)
		}
		defer f.Close()
		r = f
	}
	v, err := engine.Decode(r)
	if err != nil {
		fatal(fmt.Errorf("%s: %w", name, err))
	}
	return v
}

func print(v any) {
	e := json.NewEncoder(os.Stdout)
	e.SetEscapeHTML(false)
	e.SetIndent("", "  ")
	if err := e.Encode(v); err != nil {
		fatal(err)
	}
}

func main() {
	flags := flag.NewFlagSet("jti", flag.ExitOnError)
	flags.Usage = func() { fmt.Fprint(os.Stderr, usage) }
	key := flags.String("key", "", "match array items by this property")
	ignore := flags.String("ignore", "", "comma-separated property names to skip")
	asJSON := flags.Bool("json", false, "print changes as JSON")
	exitCode := flags.Bool("exit-code", false, "exit with 1 when the files differ")
	if len(os.Args) < 2 {
		flags.Usage()
		os.Exit(2)
	}
	if err := flags.Parse(os.Args[2:]); err != nil {
		fatal(err)
	}
	args := flags.Args()
	switch {
	case os.Args[1] == "stats" && len(args) == 1:
		print(engine.Stats(load(args[0])))
	case os.Args[1] == "schema" && len(args) == 1:
		print(engine.Schema(load(args[0])))
	case os.Args[1] == "diff" && len(args) == 2:
		opt := engine.Options{ArrayKey: *key}
		for _, k := range strings.Split(*ignore, ",") {
			if k = strings.TrimSpace(k); k != "" {
				opt.Ignore = append(opt.Ignore, k)
			}
		}
		changes := engine.Diff(load(args[0]), load(args[1]), opt)
		if *asJSON {
			print(changes)
		} else {
			for _, c := range changes {
				switch c.Op {
				case "added":
					fmt.Printf("+ %s: %s\n", c.Path, engine.Encode(c.After))
				case "removed":
					fmt.Printf("- %s: %s\n", c.Path, engine.Encode(c.Before))
				default:
					fmt.Printf("~ %s: %s -> %s\n", c.Path, engine.Encode(c.Before), engine.Encode(c.After))
				}
			}
		}
		if *exitCode && len(changes) > 0 {
			os.Exit(1)
		}
	default:
		flags.Usage()
		os.Exit(2)
	}
}
