---
id: "0199"
type: feature
status: in-progress
priority: p2
area: settings
summary: Glass look for Settings and every dialog, and remove the see-through window setting
assignee: claude
resolution: ""
created: 2026-12-30
---

## Description

Settings and all dialogs should look like glass, as in pagoru/tierra (`app/client/glass.css`): a see-through surface that blurs what is behind it. The see-through window setting (`appearance.windowOpacity`) behaves differently on each system and fails, so it goes.

## Steps to reproduce

n/a

## Expected

One glass look on Settings and every dialog; a solid window.

## Actual

Solid gray dialogs, and a window opacity setting that is not consistent.

## Environment

- Brisa version / commit: master
- OS and version: Linux, macOS
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Settings, confirm, error, password, form and search dialogs share the glass look.
- [ ] `appearance.windowOpacity` is gone, with a migration step.
- [ ] Docs updated.

## Notes

Menus keep their look.
