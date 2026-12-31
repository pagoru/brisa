---
id: "0209"
type: feature
status: open
priority: p2
area: other
summary: Open and edit a single file outside the project, listed apart in the Project card
assignee: ""
resolution: ""
created: 2026-12-31
---

## Description

Sometimes a file outside the project has to be edited, such as a config file in another folder, without opening that folder as a project.

## Steps to reproduce

n/a

## Expected

- **Open File…** in Search actions, and in the menu of empty space in the Project card, picks any file of the computer and opens it in the editor.
- The Project card shows these files in a section of their own, **External Files**, apart from the project's tree, with their folder in gray.
- They stay there when the tab closes and when the project opens again, until removed from the list. Removing one does not delete the file.

## Actual

An editor can show a file outside the project, but there is no way to choose one, and such a file has no row in the Project card.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] A file such as `~/.bashrc` can be opened, edited and saved, and the list is kept per project on this computer, not in `brisa.json`.
- [ ] A change made by another program shows, as in project files.
- [ ] A file without write permission opens and says so when saving.
- [ ] A listed file that no longer exists shows as missing and can be removed.
- [ ] Search, problems, git and AI completion do not treat the file as part of the project.
- [ ] Always select opened file selects its row.
- [ ] Tests, and `docs/files.md` updated.

## Notes

- Code: `plugins/brisa/project/src/FilesCard.tsx`, `openEditor` in `app/client/project.ts`, `.brisa/workspace.json`.
- Decide what plugins may do with these files: today they must give the whole path for a file outside the project (`app/client/plugins/host/brisa/paths.ts`).
