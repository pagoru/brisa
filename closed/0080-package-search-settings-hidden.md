---
id: "0080"
type: bug
status: done
priority: p2
area: settings
summary: The package search settings (registry.enabled, registry.jsr.enabled, registry.npm.enabled) never show in Settings
assignee: claude
resolution: "PR #336"
created: 2026-12-22
---

## Description

Settings lists the keys that start with a page's id (`found` in `SettingsModal.tsx`). No page has the id `registry`, so the three `registry.*` switches are only reachable by editing `settings.json`. Search does not find them either.

## Steps to reproduce

1. Open Settings and look for "Find packages from completion", or search for "npm".

## Expected

The switches show on a page, such as Editor under a "Package search" subheading.

## Actual

They show nowhere. Found by reading the code, not confirmed in the built app.

## Environment

- Brisa version / commit: master 4da114c
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The three switches show in Settings and in its search, with the same keys as now.
- [x] A test fails when a listed setting belongs to no page.
- [x] Docs updated.

## Notes

Related: 0052, 0057 (its page took over the Clear button that was hidden the same way).
