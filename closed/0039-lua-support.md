---
id: "0039"
type: feature
status: done
priority: p2
area: editor
summary: Support Lua with syntax colors and lua-language-server
assignee: "claude"
resolution: "PR #289"
created: 2026-12-19
---

## Description

Lua is not a language in Brisa: only CodeMirror's language data colors `.lua` files, with no scheme entry, no icon, no settings and no language server. Add it like Rust and PHP.

## Steps to reproduce

n/a

## Expected

`.lua` files have colors that follow color schemes, a file icon, and a Lua section in Settings > Languages. In a project with `.luarc.json`, `.luarc.jsonc`, `main.lua` or `conf.lua`, Brisa starts `lua-language-server` for problems, hover, completion, definitions, usages and rename.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] `.lua` files colored, with scheme support and an icon.
- [ ] lua-language-server starts for Lua projects; a clear message when it is missing.
- [ ] `languages.lua.enabled` and `languages.lua.path` settings.
- [ ] Docs updated (languages.md, language-servers.md).

## Notes

Gaps: no formatting (StyLua) and no run support.
