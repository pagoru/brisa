---
id: "0205"
type: feature
status: in-progress
priority: p2
area: git
summary: Fetch, pull, push and New Branch in the branch menu of the header
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

The branch menu in the header is the quickest way to git, but it only opens the cards and switches branches. The everyday actions should be there too.

## Steps to reproduce

n/a

## Expected

Above the branches, the menu has:

- **Fetch**.
- **Pull**, with a submenu: **Pull with Merge** and **Pull with Rebase**.
- **Push**, with the number of commits to push.
- **New Branch…**, which asks for the name and checks it out.
- The current items, Commit… and Branches and Log.

## Actual

The menu has Commit…, Branches and Log, and the lists of local and remote branches. Fetch, pull and push are only in the Changes and Log cards, and a new branch is made from Log.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] Each action does the same as in the cards, with the same questions, errors and background tasks.
- [ ] Pull with Merge and Pull with Rebase do what they say whatever `pull.rebase` is in git's configuration.
- [ ] Without a remote or upstream, the actions are disabled or offer to set it, as in the cards.
- [ ] The submenu works with the mouse and the keyboard.
- [ ] The search box of the menu still finds branches.
- [ ] Tests, and `docs/git.md` updated.

## Notes

- Code: `app/client/TitleBar.tsx` (the `branch` Dropdown), `app/client/git/branchActions.ts` (`newBranch`, `checkout`), `docs/git-history.md` (how fetch, pull and push behave today).
- Related: 0103 (branch from an issue).
