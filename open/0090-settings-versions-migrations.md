---
id: "0090"
type: feature
status: in-progress
priority: p2
area: settings
summary: Settings files carry a version, and Brisa migrates older ones when a setting is renamed or removed
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Renaming or removing a setting today silently loses its value and leaves an "Unknown setting" problem behind (`debug.previewWorker`, `preview.quality`, `registry.trigger`, `registry.delay` and `registry.cache` already did). Settings files need a version, a check of it, and migrations.

## Steps to reproduce

n/a

## Expected

- `settings.json` and `settings.local.json` have a `version`. A file without one is version 1.
- On start Brisa moves an older file to its own version, keeps comments, and keeps a copy of the file as it was.
- Settings shows which version the files are on.
- An older Brisa opens a file of a newer one without calling it a mistake and without losing or lowering anything.
- What an older Brisa then writes under an old name still counts in the newer one.
- Sync merges files of different versions without false conflicts.
- A project's `brisa.json` is committed, so it is read with old names but never rewritten.

## Actual

n/a

## Environment

- Brisa version / commit: master 733a724
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] The cases above, with tests.
- [ ] A test fails when a retired name is used again or migrations do not lead to a setting that exists.
- [ ] A misspelled name is still reported as a problem.
- [ ] Docs explain how to add a migration.

## Notes

Related: 0089 (order of the Settings pages), which may rename keys.
