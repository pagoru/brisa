---
id: "0078"
type: feature
status: done
priority: p2
area: settings
summary: Every list in Settings is in alphabetical order - pages, languages, options, tools, fonts and schemes
assignee: "claude"
resolution: "PR #323"
created: 2026-12-22
---

## Description

The lists in Settings follow the order they were added to the code, so an entry is hard to find. Sort them by the name on screen.

## Steps to reproduce

n/a

## Expected

Alphabetical by label, ignoring case: sidebar pages (GitHub and Sync included), languages and their tools, subheadings, options inside each group, project toolchain and Prettier options, fonts, color schemes, views and shared projects.

Scales (Off, Slow, Normal, Fast), Off/On/Auto choices, "Default" and "Other…" entries, and lists by date keep their order.

## Actual

n/a

## Environment

- Brisa version / commit: 51fa981
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The lists above are alphabetical, and a new setting lands in place without care for its position in `schema.ts`.
- [x] Settings still opens on Appearance.
- [x] Docs updated.

## Notes

PRs 320 and 321 add settings to the Preview page; sorting when drawing avoids conflicts.
