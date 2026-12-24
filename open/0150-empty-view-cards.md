---
id: "0150"
type: bug
status: in-progress
priority: p1
area: other
summary: With every card of a view closed, no card or file opens in it
assignee: "claude"
resolution: ""
created: 2026-12-24
---

## Description

With every card of a view closed, the rail and files do nothing when another view keeps cards. The new card does open, but in the hidden stash that holds the cards of the other views.

## Steps to reproduce

1. Have two views. One shows Project, Tasks and a terminal; the other only Changes.
2. Show the second one and close Changes.
3. Click Project, Terminal, or any other button of the rail.

## Expected

The card opens and fills the view.

## Actual

Nothing shows. Only Web Preview, Chat, HTTP and Devtools open.

## Environment

- Brisa version / commit: 2ddc087
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] In an empty view, every rail button, a file, a file's history and a task open their card in sight.
- [ ] A card that waits in the stash, such as Project, comes too.
- [ ] It also works after a restart with the view empty, and the other views keep their cards.
- [ ] Docs updated.

## Notes

Dockview puts a card with no position in the active group, which in an empty view is one of the stash. `bring` did nothing with no group in sight.
