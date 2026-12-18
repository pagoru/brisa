---
id: "0036"
type: bug
status: in-progress
priority: p3
area: settings
summary: Range sliders in Settings show the text I-beam cursor instead of the arrow or pointer
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

`app.css` sets `cursor: text` on every `input`, which includes `input[type="range"]`, so hovering a slider in Settings shows the I-beam.

## Steps to reproduce

1. Open Settings and hover any slider (for example Glass opacity once merged).

## Expected

A pointer cursor over the slider (not the I-beam), including disabled ones showing the default arrow.

## Actual

I-beam.

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] All range inputs use `cursor: pointer`; disabled ones use `default`.
- [ ] Docs updated (n/a if none).

## Notes

Related: 0035 (adds a slider).
