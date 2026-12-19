---
id: "0062"
type: feature
status: in-progress
priority: p2
area: editor
summary: Inside import "<cursor>" in TS/JS, Ctrl+Space and typing list deno.json aliases, prefix folders and relative paths
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

In `import {} from '<cursor>'` the specifier offers nothing. It must list: `imports` keys of the governing `deno.json` (also exact keys such as `"@std/cli"`); prefix keys ending in `/` that map to a folder (`"system/": "./src/system/"`, `"@shared/": "../../../shared/src/"`, possibly outside the project), so typing `@shared/` lists that folder's files and subfolders, deeper as you go; relative paths (`./`, `../`) listing local files and folders with their extension. Node projects: `package.json` dependencies and `imports`.

## Steps to reproduce

1. Open a .ts file in a project with the deno.json above, type `import {} from "@shared/`.

## Expected

Files and folders of the mapped directory are listed.

## Actual

Nothing is listed, nor for aliases or `./`.

## Environment

- Brisa version / commit: master 2e57fb7
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Aliases, prefix folders (also outside the root) and relative paths complete.
- [ ] package.json dependencies complete in Node mode.
- [ ] Tests and docs updated.

## Notes

Related: 0048, 0052, 0058.
