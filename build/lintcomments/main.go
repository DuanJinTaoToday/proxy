package main

import (
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

var walkthrough = regexp.MustCompile(`(?i)^(?:[0-9]+(?:[.)][[:space:]]+|、)|(?:step|步骤)[[:space:]]*[0-9]+[:：.]|(?:the method works|the returned function does the following)\b)`)

func main() {
	list, err := exec.Command("git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "api", "apps", "build", "pkg", "tests").Output()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	failed := false
	paths := strings.SplitSeq(string(list), "\x00")
	for path := range paths {
		if filepath.Ext(path) != ".go" {
			continue
		}
		hasWalkthrough, err := checkFile(path)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			fmt.Fprintln(os.Stderr, err)
			failed = true
		}
		failed = failed || hasWalkthrough
	}
	if failed {
		os.Exit(1)
	}
}

func checkFile(path string) (bool, error) {
	positions := token.NewFileSet()
	file, err := parser.ParseFile(positions, path, nil, parser.ParseComments|parser.SkipObjectResolution)
	if err != nil || ast.IsGenerated(file) {
		return false, err
	}
	failed := false
	for _, group := range file.Comments {
		for _, comment := range group.List {
			body := strings.TrimSuffix(comment.Text[2:], "*/")
			for _, line := range strings.Split(body, "\n") {
				line = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "*"))
				if walkthrough.MatchString(line) {
					fmt.Fprintf(os.Stderr, "%s: no-logic-walkthrough: Remove the implementation walkthrough. Express the steps with names or named tests.\n", positions.Position(comment.Pos()))
					failed = true
					break
				}
			}
		}
	}
	return failed, nil
}
