---
id: "0130"
type: bug
status: in-progress
priority: p1
area: other
summary: Copying a folder copies what its links point to
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

A folder with a pnpm or Deno `node_modules` grows about three times when duplicated or pasted, and links in a loop make the copy fail.

## Steps to reproduce

1. Duplicate a project folder installed with pnpm.
2. Compare the sizes.

## Expected

Links are copied as links.

## Actual

137 MB became 404 MB. With a loop: "Too many levels of symbolic links".

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Links inside a copied folder stay links.
- [ ] A folder with links in a loop is copied.
- [ ] Docs updated.

## Notes

n/a
