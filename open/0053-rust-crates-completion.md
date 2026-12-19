---
id: "0053"
type: feature
status: open
priority: p2
area: editor
summary: Ctrl+Space also finds crates on crates.io in Rust files and adds them to Cargo.toml
assignee: ""
resolution: ""
created: 2026-12-19
---

## Description

Follow-up to 0048 and 0052 (package completion for @std, JSR and npm, see docs/registry-completion.md). Search crates.io (`/api/v1/crates?q=`, needs a User-Agent) and add the crate to `[dependencies]` of the nearest Cargo.toml (`name = "x.y.z"`); no install step, cargo fetches on build. Use the same provider pattern: own heading, footer spinner, preview card that names the exact change before it is made, 24 hour cache, cancel, per-registry setting, and the "known names are never searched" rule. Look for it only in Rust files, and not after `.`, `::` or `->`. Base on the newest open package completion PR (300/301) or master.

## Steps to reproduce

n/a

## Expected

In a .rs file with a Cargo.toml, typing `serde` and pressing Ctrl+Space lists crates; Enter adds `serde = "x.y.z"` to `[dependencies]` and the name to the file.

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
