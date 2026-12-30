---
id: "0197"
type: bug
status: done
priority: p2
area: editor
summary: Generics in React files get tag colors and break the parse
assignee: "Claude"
resolution: "PR #422"
created: 2026-12-30
---

## Description

In `.tsx` files the brackets of some generics are colored like JSX tags. The grammar (`@lezer/javascript`)
reads them as broken JSX.

## Steps to reproduce

1. Open a `.tsx` file.
2. Type `const N = <Extra = {},>({ a }: Props<Extra>) => <></>;` or `<NavBar<{ foo: 123 }> a={1} />`.

## Expected

Brackets in plain text color, type arguments colored as types and values.

## Actual

Yellow brackets, and the code after them is parsed wrong.

## Environment

- Brisa version / commit: bf85bff
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Both forms parse and are colored as TypeScript.
- [x] Docs updated.

## Notes

n/a
