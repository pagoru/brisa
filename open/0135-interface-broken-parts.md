---
id: "0135"
type: bug
status: in-progress
priority: p1
area: other
summary: The last task cannot be run, files stay highlighted, tabs are cut, and five more broken parts of the interface
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

Eight parts of the interface do not work or cannot be read. Found by going through every panel of the real app (WebKitGTK) with a sample project.

## Steps to reproduce

1. Tasks: with a long command in a 260 px card, click Run on the last task.
2. Project: open files in several folders one after another.
3. Open six cards in one 360 px group, then open Issues from the rail.
4. Light theme: look at the problem counts under the Project card.
5. Settings > Sync with no repository: look at the switch.
6. Log at 260 px: look at a commit that has branches.
7. Docker at 300 px: look for the buttons.
8. Click an empty card and press a letter.

## Expected

See the acceptance criteria.

## Actual

- The list is as wide as the longest command, and its scrollbar covers the last row.
- Rows inside folders keep the highlight: `sameRow` in FilesCard.tsx compares only the folder's own path.
- The new tab is cut ("Is"). Dockview scrolls to it while it is still empty, and puts the old place back on the next frame.
- Dark red and yellow on a nearly black pill.
- A lone gray dot: disabled buttons lose their background.
- The names push the message out and are clipped.
- Error text and buttons are out of sight.
- A blue frame around the whole card.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux, WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The last task runs, and long commands end in an ellipsis.
- [ ] Only the open file is highlighted.
- [ ] The tab of the active card is always whole, unless it is wider than the bar.
- [ ] The counts can be read in both themes.
- [ ] A disabled switch looks like a switch.
- [ ] Every commit shows its message.
- [ ] Docker's text wraps and its buttons are in view.
- [ ] No frame around the card; controls keep theirs.
- [ ] Docs updated.

## Notes

Before and after pictures: https://claude.ai/code/artifact/a16bef3b-9fec-4bec-954b-2d08337a6524
