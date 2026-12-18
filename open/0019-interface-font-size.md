---
id: "0019"
type: feature
status: in-progress
priority: p3
area: settings
summary: Setting for the font size outside the editor
assignee: "cout970"
resolution: ""
created: 2026-12-18
---

## Description

`editor.fontSize` and `terminal.fontSize` change editors and terminals. The rest of the window (tree, tabs, cards, menus, Settings) has fixed sizes, too small for some people and screens.

## Steps to reproduce

n/a

## Expected

- New setting `appearance.fontSize`, in Settings > Appearance, for all text outside editors and terminals. The default is today's size.
- Smaller and larger texts keep their proportion to it.
- Rows, buttons, tabs, inputs and icons grow with the text, so nothing is cut or overlaps.
- It applies at once and does not change the size of the code, nor zoom.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] The default looks exactly as today.
- [ ] At the smallest and the largest size, the tree, tabs, rail, Git, Tasks, Docker, Settings, menus and dialogs are readable, with no cut text.
- [ ] Lists that compute their height by row stay aligned and scroll correctly.
- [ ] Editors and terminals do not change.
- [ ] docs/settings.md updated.

## Notes

Sizes are written in pixels across the stylesheets of `app/client` (about 60 places), so they need variables in `tokens.css` first. Setting: `app/client/settings/schema.ts`.
