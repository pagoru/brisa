---
id: "0154"
type: feature
status: done
priority: p1
area: other
summary: A plugin API for the whole of Brisa in TypeScript and Rust, with every panel a plugin that can be left out
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

Everything Brisa has is built in, so everyone installs and loads all of it. Wanted:

- An API that reaches the whole IDE: add panels, change the ones there are, and everything around them.
- Plugins written in TypeScript or in Rust, with the same API in both.
- Plugins published in the official repository.
- Every panel is a plugin, so anyone can have a lighter Brisa and add only what they use.

The user asked for a mock and the written API first. This issue replaces decision D7 (no extensions) once the user confirms.

## Steps to reproduce

n/a

## Expected

The design in `docs/plugins/`, and a mock of the store, the choice at the first start, the light window, and plugins that add and change panels.

## Actual

n/a

## Environment

- Brisa version / commit: 92c757f
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Mock with every panel as a plugin.
- [ ] `docs/plugins/` has the whole API in TypeScript and Rust, and how to write, test and publish a plugin.
- [ ] The user answered the open questions.
- [ ] The plugin host, the API packages and the store are built (issues of their own).
- [ ] Every panel moved to a plugin (issues of their own).

## Notes

Related: `docs/rail.md`, `docs/plan/decisions.md` (D7).
