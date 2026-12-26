---
id: "0189"
type: feature
status: done
priority: p2
area: editor
summary: Ctrl+Space on an import whose library is not installed finds the library and installs it
assignee: "claude"
resolution: "PR #414"
created: 2026-12-26
---

## Description

An import of a library that the project does not have shows `TS2307 Cannot find module '@std/fs'` and nothing helps from there. Ctrl+Space on such an import should offer to install the library, search for it, or recommend one.

## Steps to reproduce

n/a

## Expected

- With the cursor anywhere in the import, Ctrl+Space lists the library of that exact name first, with a preview of what is added to `deno.json` or `package.json`. Enter installs it, with no second question, and the error goes away.
- In a Deno project both JSR and npm are looked at. In a Node project npm, with `@types/...` when the library has no types of its own.
- When no library has the name, close names are offered, and picking one corrects the import too.
- A library that `package.json` lists but is not on disk is only installed.
- The card of the error has a button that opens the same list.

## Actual

n/a

## Environment

- Brisa version / commit: a232b18
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [x] The five cases above.
- [x] Nothing is sent while typing, and nothing at all with `registry.enabled` off.
- [x] The npm rows no longer show a "quality" of thousands of percent (npm changed its scores); weekly downloads instead.
- [x] Docs updated.

## Notes

Extends docs/registry-completion.md (0048, 0052, 0068).
