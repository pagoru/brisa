---
id: "0049"
type: feature
status: done
priority: p2
area: editor
summary: Warn in JS/TS when a Promise-returning call is a statement that is not awaited, handled, returned or voided
assignee: "claude"
resolution: "PR #298"
created: 2026-12-19
---

## Description

Like WebStorm's "Promise returned from X is ignored": an expression statement that calls something returning a Promise (or any thenable) without `await`, `.catch(...)`, `.then(a, b)`, `return`, assignment or `void` is probably a bug. Show a yellow squiggle and a Problems entry. Uses the type checker (like typescript-eslint `no-floating-promises`), never a regex.

## Steps to reproduce

n/a

## Expected

- `fetchData();` where `fetchData` is async warns. `await fetchData()`, `void fetchData()`, `fetchData().catch(f)`, `fetchData().then(a, b)`, `return fetchData()`, `const p = fetchData()` and `Promise.all([...])` as an argument do not.
- Quick fixes: "Add await" (only inside async functions, or top-level in modules) and "Mark as ignored with void".
- Works in Deno and Node projects, TS and JS files.
- Setting Settings > Languages > TypeScript > "Warn on unawaited promises" (default on).

## Actual

No warning today.

## Environment

- Brisa version / commit: master 8d37df4
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Warning on floating promises with no false positives for the cases above.
- [ ] Quick fixes work.
- [ ] Setting turns it off.
- [ ] Tests and docs (docs/floating-promises.md) updated.

## Notes

Check is cheap: only expression statements that are calls are typed.
