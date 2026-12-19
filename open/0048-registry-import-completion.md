---
id: "0048"
type: feature
status: in-progress
priority: p2
area: editor
summary: Ctrl+Space also finds @std, JSR and npm packages that export the typed name, previews them, and adds the import and the config entry
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

In a Deno project, typing a name such as `parseArgs` and pressing Ctrl+Space should also search the standard library (`@std`), JSR and npm for packages that export it. The popup order is: local, installed libraries (already provided by the language service), `@std`, other JSR packages, npm.

Selecting a row shows a preview card before anything changes: package, scope and author, latest version, description, the symbol's signature and docs, runtime compatibility, score, and the exact config line that will be added. Accepting adds the entry to `deno.json` `imports` (e.g. `"@std/cli": "jsr:@std/cli@^1.0.9"`, or `"yargs": "npm:yargs@^17"`) and inserts `import { parseArgs } from "@std/cli";`.

Requests go only to jsr.io, api.jsr.io and registry.npmjs.org, only on explicit Ctrl+Space, never on typing. A setting turns it off. No telemetry.

## Steps to reproduce

1. n/a

## Expected

See Description. Offline or failing lookups show nothing and never block the local list.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Ctrl+Space in a Deno project lists @std, JSR and npm rows that really export the name.
- [ ] A preview card shows details and the config change before anything is written.
- [ ] Accepting edits `deno.json` (formatting kept) and inserts the import.
- [ ] Setting `registry.enabled` turns it off; caching for 24 hours.
- [ ] Docs updated.

## Notes

Mock: https://claude.ai/artifact/5GZSnvkCi3g1piK4pBW1YZ. Node projects (package.json) and Cargo are a later step.
