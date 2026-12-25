---
id: "0171"
type: bug
status: done
priority: p1
area: other
summary: Some calls of the plugin API do not check the permissions of plugin.json
assignee: "Claude"
resolution: "PR #402"
created: 2026-12-25
---

## Description

Parts of the plugin API work without the permission that they need, or check less than what they do. Found by an audit; the details are with the maintainer.

## Steps to reproduce

n/a, reported privately.

## Expected

Every call that reads, changes or runs something checks the permission for exactly that.

## Actual

Some do not.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Each call of the API names the permission it needs, and fails with `not-allowed` without it.
- [x] Tests go over them.
- [x] The wording for people has everything a plugin can do.
- [x] Docs updated.

## Notes


