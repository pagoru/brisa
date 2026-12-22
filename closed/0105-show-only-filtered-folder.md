---
id: "0105"
type: feature
status: done
priority: p2
area: other
summary: A button in the Project panel shows only the filtered folder, with its files starting at the left edge
assignee: ""
resolution: "PR #347"
created: 2026-12-22
---

## Description

Filter from Here tints a folder in the Project panel and limits searches and tasks to it, but the tree still shows the whole project. In a deep folder the rows start far to the right and other folders are in the way. A button on the panel's tab bar should show just the filtered folder, indented as if it were the project's top folder.

The user approved a mock on 2026-12-22.

## Steps to reproduce

n/a

## Expected

- A funnel button is the first of the buttons on the Project panel's tab bar. It is in the accent color while on, and disabled, with a tooltip that says how to filter, while no folder is filtered.
- While on, the first row is the filtered folder in bold with its path from the project. Its files use the indent that the project's top level has, and the filter tint is off.
- New File, New Folder, Copy Path, Reveal, paste and drop on empty space act on the shown folder. The menu there also has Show the Whole Project and Clear Folder Filter.
- Select Opened File, for a file outside the folder, goes back to the whole project.
- Clearing the filter turns it off. The choice is kept per project.

## Actual

n/a

## Environment

- Brisa version / commit: 1b5c660
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The button and the tree behave as in Expected.
- [x] A filtered folder that is renamed or deleted does not leave an empty tree.
- [x] Dragging a row to empty space moves it to the shown folder.
- [ ] Works in a zip opened as a project (built as a menu item, not tested in the app).
- [x] Docs updated (`files.md`, `search.md`).

## Notes

- 2026-12-22: "Tabs to the left" in the request was read as the indentation of the rows; the user approved the mock built that way.
- The mock is the real client with a small patch to `FilesCard.tsx`, `Workspace.tsx` and `find/folder.ts`, kept in the project files under `filtered-folder/src/`.
