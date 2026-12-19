---
id: "0064"
type: bug
status: in-progress
priority: p2
area: editor
summary: The background problems check must skip files ignored by .gitignore (and other git excludes) and noise folders
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

The project-wide background check reports errors and warnings for files that .gitignore hides (generated code, build output, local scratch), which fills the project card counts and the Problems list with noise. Use git's own ignore logic, work outside git with a default ignore list, drop problems already reported for files that become ignored, and offer a setting to include ignored files (off by default).

## Steps to reproduce

1. Open a git project with `generated/` in .gitignore and a broken file in it.
2. Wait for the background check.

## Expected

No problems for ignored files; counts and list exclude them.

## Actual

Problems of ignored files show.

## Environment

- Brisa version / commit: master 7db82d9
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Ignored files (nested .gitignore, info/exclude, global excludes) are not checked.
- [ ] Non-git folders skip node_modules, dist, build, target and similar.
- [ ] Problems of files that become ignored disappear at the next scan.
- [ ] Setting problems.includeIgnored (off) includes them.
- [ ] Tests and docs/problems.md updated.

## Notes

Uses `git ls-files --cached --others --exclude-standard`; tracked files stay checked.
