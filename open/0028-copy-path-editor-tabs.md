---
id: "0028"
type: feature
status: in-progress
priority: p2
area: editor
summary: Copy Path and Copy Relative Path in the menu of editor tabs
assignee: "cout970"
resolution: ""
created: 2026-12-18
---

## Description

The context menu of a file in the Project card has Copy Path and Copy Relative Path. The menu of an editor tab does not, so copying the path of an open file means finding it in the tree first.

## Steps to reproduce

n/a

## Expected

- Right-clicking the tab of a file offers Copy Path (absolute) and Copy Relative Path (from the project folder).
- The labels and the copied text are the same as in the Project card.

## Actual

The tab menu has only the close actions, Show History and the workflow actions.

## Environment

- Brisa version / commit: master (ba9229a)
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Both items are in the menu of editor tabs and copy the right path to the clipboard.
- [ ] They act on the tab that was clicked, also when it is not the active one.
- [ ] Tabs that are not files, such as terminals, do not have them.
- [ ] A file outside the project offers only Copy Path.
- [ ] Tests cover a file inside the project, one outside, and a tab that is not a file.
- [ ] Docs updated.

## Notes

The menu is `tabMenu` in `app/client/tabs.ts`. The Project card's items are in `app/client/cards/FilesCard.tsx`; share the code that makes the relative path.
