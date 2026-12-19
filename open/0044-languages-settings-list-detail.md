---
id: "0044"
type: feature
status: in-progress
priority: p2
area: settings
summary: Settings > Languages shows a list of languages and the selected one's page, and Settings scrolls where it overflows
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Settings > Languages stacks every language's panel in one long page. Long paths, install commands and errors are clipped or squeeze their rows, and the sidebar does not scroll on short windows. Redesign it like New Project: a list on the left (logo, name, one-line description, install state), and the selected language's page on the right (status, tools with Install, settings). Mock: https://claude.ai/artifact/DE7SMQYDEzEftYpL76Z3e2

## Steps to reproduce

n/a

## Expected

- Languages: list left, detail right; "Install all" in the header; Lua included.
- Sidebar, list and detail panes scroll on their own.
- Paths and commands scroll sideways in one line, buttons wrap, errors are capped in height and scroll.

## Actual

One long page; overflowing content is clipped by the cards with no scroller.

## Environment

- Brisa version / commit: master 6a182d0
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] List and detail as in the mock, with per-language install state.
- [ ] No clipped content in Settings; each pane scrolls.
- [ ] Search still finds languages.
- [ ] Docs updated.

## Notes

Related: 0039 (Lua), 0041 (install).
