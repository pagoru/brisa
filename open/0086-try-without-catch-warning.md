---
id: "0086"
type: feature
status: in-progress
priority: p2
area: editor
summary: Warn in JS/TS when a try has a finally but no catch, with a setting to turn it off
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

A `try` should always have a `catch`. `try { } finally { }` lets the error through unhandled, so show a yellow warning on it, in the same way as the ignored Promise warning (issue 0049), with a setting of its own.

## Steps to reproduce

n/a

## Expected

- `try { a(); } finally { b(); }` warns on the `try` keyword.
- `try` with a `catch`, with or without `finally`, does not warn.
- `try` with neither stays the syntax error TypeScript already gives, without a second message.
- Quick fix: "Add catch".
- Works in TS and JS files of Deno and Node projects.
- Setting in Settings > Languages > TypeScript, on by default.

## Actual

No warning today.

## Environment

- Brisa version / commit: master 733a724
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] The cases above, with tests, also for nested `try`.
- [ ] The quick fix keeps the `finally` and the indentation.
- [ ] The setting turns it off.
- [ ] Docs updated.

## Notes

Related: 0049. Needs only the syntax tree, no types.
