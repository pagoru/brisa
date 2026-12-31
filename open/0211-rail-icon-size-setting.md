---
id: "0211"
type: feature
status: in-progress
priority: p3
area: rail
summary: Setting for the size of the rail's icons
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

The icons of the rail are small for some screens and people. They grow only with `appearance.fontSize`, which changes the text of the whole window.

## Steps to reproduce

n/a

## Expected

A setting in Settings > Rail, such as `rail.iconSize`, makes the icons and their buttons bigger, and the rail wider with them. The default is today's size.

## Actual

The buttons are 28 px and the rail 40 px, multiplied by the scale of the interface font size.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] It applies at once, with the rail at the right, the left and the bottom.
- [ ] Icons, counts, the open mark, spaces, lines and Background Tasks keep their proportion and are sharp.
- [ ] It adds to `appearance.fontSize` and changes nothing outside the rail.
- [ ] With more icons than fit, all can still be reached.
- [ ] It travels with settings sync.
- [ ] Tests, and `docs/rail.md` updated.

## Notes

Code: `.rail` in `app/client/app.css` (sizes use `--ui-scale`), `app/client/settings/schema.ts` (`rail.*`), `app/client/settings/RailPage.tsx`. Related: 0019, 0114, 0158.
