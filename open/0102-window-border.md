---
id: "0102"
type: feature
status: in-progress
priority: p2
area: other
summary: "A border around the outer edge of the whole window, so it stands out from what is behind it"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

On Linux the window has no frame and no shadow, so over a dark desktop or another dark window its edge is hard to see. Wanted: a border around the whole window (not around each card).

A mock comes first; no app code until the user approves it. Mock: project files `window-border/`.

## Steps to reproduce

n/a

## Expected

- A line on the window's outer edge that follows its rounded corners.
- Drawn over the page (`body::after`, no pointer events), so the layout does not move and dialogs stay inside it.
- Every Brisa window has it, the Preview window too.
- None when the window is maximized or full screen, as with the round corners (`html.round`).
- Proposed look (asked for by the user): 1 px that follows the window background, the project glow, but more intense. Where there is no glow it is a soft neutral line. The mock also shows neutral, the project color and 2 px.

## Actual

The window ends without a line.

## Environment

- Brisa version / commit: master 04fce6b
- OS and version: Linux (Fedora); see the notes for macOS and Windows
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The mock is approved and the window matches it.
- [ ] Visible in the Darcula, Dark and Light themes, and with glass.
- [ ] Gone when maximized or full screen.
- [ ] Docs updated (the window corners page in `docs/`).

## Notes

The mock intensifies the line with `mix-blend-mode` inside `.glow`: check its cost in WebKitGTK (see 0067, slow glow in full screen) and with glass or the glow turned off.

macOS and Windows 11 round the window themselves, and `html.round` is Linux only. A line there needs the system's own radius, to be checked on a real computer.
