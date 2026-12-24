---
id: "0156"
type: feature
status: done
priority: p2
area: other
summary: System Usage tells more about Brisa itself and what each of its programs is made of
assignee: "claude"
resolution: "PR #390"
created: 2026-12-24
---

## Description

In the System Usage card, Brisa is one line: four numbers for the window, the core, git and everything else. When it uses a lot, nothing says which part, since when, or whether the window was slow because of it. Tasks, terminals and language servers are one line each too, whatever they run.

The user asked for a more extended look, down to each plugin, and approved the mock.

## Steps to reproduce

n/a

## Expected

A row of "Brisa and its tasks" opens to:

- its parts, with the same numbers: for Brisa the window, the core and the network; for the others their programs
- charts of its processor and memory, over the time picked above
- facts: for how long it runs, processor time, threads, open files, what it read and wrote
- for Brisa, when the window took long to answer a key or a click, and in which panel

## Actual

n/a

## Environment

- Brisa version / commit: after 0155 (PR 389)
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The parts add up to their row.
- [x] Nothing more is measured while no row is open, apart from the slow answers, which cost nothing while idle.
- [x] What a system does not tell is left out, not shown as 0.
- [x] Docs updated.

## Notes

Numbers for each plugin need the plugin host first (0154): Rust plugins and programs can be measured, TypeScript ones share the window, so only their processor time can be estimated.
