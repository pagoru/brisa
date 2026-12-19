---
id: "0052"
type: feature
status: in-progress
priority: p2
area: editor
summary: Ctrl+Space also finds npm packages, writes them to deno.json (npm:) or package.json, and offers npm install in Node projects
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Follow-up to 0048 (@std and JSR). Add an npm provider on the same interface, searching registry.npmjs.org, with its own heading, footer spinner and preview card. Detect Deno or Node from the nearest config: in a Deno project picking a package writes `"pkg": "npm:pkg@^x"` to the nearest deno.json imports; in a Node project it writes `"pkg": "^x"` to the nearest package.json dependencies and, after a confirmation, runs the project's package manager install (pinned Node, background task). Local symbols and installed libraries (deno.json imports, package.json dependencies, node_modules) keep showing first, are never searched online, and a name already imported, declared in the file, or already a dependency never triggers a search. Each registry has its own setting. Cargo stays out of scope.

## Steps to reproduce

n/a

## Expected

Typing `express` and pressing Ctrl+Space in a Node project lists npm packages under their own heading. Enter adds the dependency, inserts the import and offers `npm install`. In a Deno project the same adds `npm:express@^x` to deno.json.

## Actual

Only @std and JSR packages are found, and only in projects with a deno.json.

## Environment

- Brisa version / commit: master after 0048
- OS and version: any
- Deno / Node versions: as pinned in brisa.json

## Acceptance criteria

- [ ] npm search with own spinner and heading, cached 24 hours, offline fails gracefully.
- [ ] Deno and Node config writes, nearest config wins.
- [ ] Confirmation, then install as a background task with the pinned Node.
- [ ] Known names never searched; per-registry settings.
- [ ] Docs updated (docs/registry-completion.md).

## Notes

Related: 0048, 0051 (popup restyle owns row visuals).
