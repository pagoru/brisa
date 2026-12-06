# Git card

Open it with ⌘9, ⌘K (to commit), the **+** button or the branch menu in the title bar. It has two pages. Everything runs the `git` command line ([why](plan/git.md)), so hooks, credentials and config work as in a terminal.

## Changes

- Changed files have checkboxes. Tracked changes start checked, new (untracked) files unchecked.
- Click a file to see its diff, side by side or unified. In a modified file, each block of lines has its own checkbox, so you can commit only part of it. If a block you checked is edited before you commit, it drops out of the selection.
- **Commit** takes the checked files as they are on disk. Everything else stays as it was, including what you staged by hand.
- **Amend** replaces the last commit and fills in its message. With no file checked it only changes the message. Amending a commit that is on a remote asks first.
- The message is kept until you commit, even if you close the app.
- Double-click a file to open it.
- During a merge, rebase, cherry-pick or revert, committing includes everything git staged. Conflicts block it: fix them and run `git add` in a terminal.

## Log

- All branches, remote branches and tags as a graph. Search by message, author or hash (the graph hides while searching).
- Click a branch on the left to see only its history. Click it again for everything.
- Click a commit to see its message, author, changed files and their diffs. A merge is compared with its first parent.
- Right-click a commit to start a branch there or copy its hash.

## Branches

| Action | How |
| --- | --- |
| Check out | Double-click, or right-click. A remote branch gets a local branch that tracks it |
| New branch | **+** above the list, or right-click a branch or commit |
| Rename | Right-click a local branch |
| Delete | Right-click. Local or on its remote |

`↑` and `↓` count commits ahead of and behind the upstream. `gone` means the remote branch was deleted.

## Safety

- Nothing here discards uncommitted work. When git refuses a switch because it would overwrite changes, its message is shown and nothing changes.
- Deleting a branch always asks. The question says how many commits no other branch or tag has.
- Deleting on a remote says that it affects everyone.
- A branch checked out in another worktree cannot be switched to or deleted.

## Not yet

Fetch/pull/push, rebase, cherry-pick, revert, reset, merge, stash and conflict tools.
