---
id: "0055"
type: feature
status: open
priority: p2
area: editor
summary: Ctrl+Space also finds LuaRocks in Lua files, inserts a require line and adds them to the rockspec
assignee: ""
resolution: ""
created: 2026-12-19
---

## Description

Follow-up to 0048 and 0052 (package completion for @std, JSR and npm, see docs/registry-completion.md). Search luarocks.org (the host is not reachable from the cloud sandbox: check the real API on a Mac first), insert `local name = require("name")`, add the rock to `dependencies` of the nearest .rockspec if any (the Lua template has none), and offer `luarocks install` as a background task. Use the same provider pattern: own heading, footer spinner, preview card that names the exact change before it is made, 24 hour cache, cancel, per-registry setting, and the "known names are never searched" rule. Look for it only in Lua files, and not after `.`, `::` or `->`. Base on the newest open package completion PR (300/301) or master.

## Steps to reproduce

n/a

## Expected

In a .lua file, typing `json` and pressing Ctrl+Space lists rocks; Enter inserts the require line, updates a rockspec if present and asks to install.

## Actual

Only JS/TS files search registries.

## Environment

- Brisa version / commit: after 0052
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Search with its own spinner, heading and preview card; cached 24 hours; offline fails gracefully.
- [ ] Config write keeps the file's formatting and is skipped if the name is already listed.
- [ ] Setting to turn it off; docs updated (docs/registry-completion.md); tests for the config edit.

## Notes

Related: 0048, 0052, 0040 (templates), 0053-0055 siblings.
