---
id: "0053"
type: feature
status: in-progress
priority: p2
area: editor
summary: Ctrl+Space also finds crates (Rust), Packagist packages (PHP) and LuaRocks (Lua) and adds them to Cargo.toml, composer.json or the rockspec
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Follow-up to 0048 and 0052. Package completion exists for JS/TS (@std, JSR, npm). Add the same for every language Brisa has templates and a server for: Rust (crates.io, Cargo.toml), PHP (Packagist, composer.json) and Lua (LuaRocks, rockspec). Same provider pattern, popup rows, preview card, footer spinner, 24 hour cache, cancel and per-registry settings.

## Steps to reproduce

n/a

## Expected

In a `.rs` file with a Cargo.toml, typing `serde` and pressing Ctrl+Space lists crates under their own heading; Enter adds `serde = "x.y.z"` to `[dependencies]`. In `.php` with composer.json, packages go to `require` and Brisa offers `composer install`. In `.lua`, the row inserts a `require` line, adds the rock to the nearest rockspec if any, and offers `luarocks install`.

## Actual

Only JS/TS files search registries.

## Environment

- Brisa version / commit: after 0052
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] crates.io, Packagist and LuaRocks searches with own spinner, heading, card, cache and cancel.
- [ ] Config writes keep the file's formatting; known names are never searched.
- [ ] Per-registry settings; docs updated (docs/registry-completion.md, docs/project-templates.md note).

## Notes

Related: 0048, 0052, 0040.
