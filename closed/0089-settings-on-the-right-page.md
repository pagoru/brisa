---
id: "0089"
type: feature
status: done
priority: p2
area: settings
summary: Every setting shows on the page of Settings where it belongs, such as background tasks outside Appearance
assignee: claude
resolution: "PR #336"
created: 2026-12-22
---

## Description

Settings places an option by the first word of its key, so some show where nobody looks (Background tasks under Appearance, the keymap of the whole window under Editor) and some show nowhere (Discord, the problems check, package search). Editor is one long list.

## Steps to reproduce

n/a

## Expected

Each option is on the page and under the subheading of what it changes. The keys in `settings.json` stay the same, so no file needs a migration.

## Actual

n/a

## Environment

- Brisa version / commit: master 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Background tasks, pausing while typing and the problems check share a page of their own.
- [x] Keymap and Discord have pages.
- [x] Editor, Files, Preview and Terminal are split by subheadings.
- [x] No key is renamed.
- [x] A test fails when a listed setting belongs to no page (covers 0080).
- [x] Docs updated.

## Notes

Closes 0080 too. Alphabetical order (0078) stays inside pages and subheadings. Settings versions and migrations are separate work.
