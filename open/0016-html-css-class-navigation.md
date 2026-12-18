---
id: "0016"
type: feature
status: in-progress
priority: p3
area: editor
summary: Go from an HTML class to its CSS and back
assignee: "cout970"
resolution: ""
created: 2026-12-18
---

## Description

Class names are completed from the project's stylesheets (docs/class-names.md), but there is no way from a class in the markup to its rules, or from a rule to the places that use it.

## Steps to reproduce

n/a

## Expected

- Cmd/Ctrl+click or Go to definition on a class in `class="…"` goes to its CSS rule. With several rules, the usages popup lists them.
- The same on `.name` in a stylesheet lists the HTML, JSX, TSX, Vue, Svelte and PHP files that use it.
- The places are the ones where class names are completed today: `class`, `className`, `clsx`, `cn` and the like.
- Find usages works from both sides, also for ids (`id="x"` and `#x`).
- CSS, SCSS and Less, also inside `<style>`, with nested selectors (`&.active`, `&-item`).
- A class without rules, or a rule without uses, says so. Tailwind classes have no file to go to and keep their hover.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] Works both ways, with one result and with several.
- [ ] `.btn` does not match `.btn-primary`.
- [ ] Classes written in full inside conditional strings are found.
- [ ] Fast in a large project, without blocking typing; installed and ignored folders are left out.
- [ ] Tests; docs/class-names.md and docs/symbols.md updated.

## Notes

Where classes are: `app/client/editor/classContext.ts`. Stylesheets: `app/core/types/classes.ts`, `stylesheets.ts`. Popup: `app/client/editor/SymbolPopups.tsx`. Names built at run time (`` `btn-${size}` ``) are out of scope.
