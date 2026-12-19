# Changes and Log cards

Git is two cards, each opened, moved and closed on its own. **Changes**: ⌘9, ⌘K (to commit), the rail or the title bar branch menu. **Log** (with the branches): ⇧⌘9, the rail or the branch menu. Both show the branch, fetch/pull/push and the origin prompt on top. An older layout with the single Git card opens as Changes (as Log if it showed the log), and a saved view or rail order that lists Git gets Changes. Everything runs the `git` command line ([why](plan/git.md)), so hooks, credentials and config work as in a terminal.

## Changes

- Changed files have checkboxes. Tracked changes start checked, new (untracked) files unchecked.
- Click a file to preview its diff on the right (below on a very narrow card), side by side or unified. In a modified file, each block of lines has its own checkbox, so you can commit only part of it. If a block you checked is edited before you commit, it drops out of the selection.
- **Commit** takes the checked files as they are on disk. Everything else stays as it was, including what you staged by hand.
- **Amend** (checkbox above the message) replaces the last commit and fills in its message. With no file checked it only changes the message. Amending a commit that is on a remote asks first.
- The message is kept per project, even if you close the app. After a commit it stays in the box as the last message, selected, so typing replaces it.
- Double-click a file to open it.
- Files are grouped in a folder tree with a checkbox per folder: see [Changes tree](git-changes-tree.md).
- Right-click a file: **Open Diff**, **Stage**, **Unstage** or **Restore…**. Restore throws away the file's changes, staged ones too, after asking; a new file that was added is deleted. A `staged` mark shows what the index has.
- **Commit and Push** commits, then pushes.
- During a merge, rebase, cherry-pick or revert, committing includes everything git staged.

## Log

- All branches, remote branches and tags as a graph. Search by message, author or hash (the graph hides while searching).
- Click a branch on the left to see only its history. Click it again for everything.
- Click a commit to see its message, author, changed files and their diffs. A merge is compared with its first parent.
- ⌘-click or ⇧-click picks several commits. Right-click for [history actions](git-history.md).

## File history

Right-click a file in the Project card, an editor tab or Changes: **Show History** lists the commits that changed it, across renames. Click one to see what it did to the file.

## Branches

| Action | How |
| --- | --- |
| Checkout | Double-click, or right-click. A remote branch gets a local branch that tracks it. A branch that is behind is fast-forwarded, as of the last [fetch](git-history.md); one with its own new commits is left as it is and you are told |
| Checkout, with changes | Right-click: **Stash and Checkout** (new files included), **Discard Changes and Checkout** (loses edits to tracked files) or **Force Checkout** (also overwrites new files in the way). The ⋯ beside a branch in the title bar, or a refused Checkout, offers the same |
| New branch | **+** above the list, or right-click a branch or commit |
| Rename | Right-click a local branch |
| Delete | Right-click. Local or on its remote |
| Merge, rebase | Right-click, see [git-history.md](git-history.md) |

`↑` and `↓` count commits ahead of and behind the upstream. `gone` means the remote branch was deleted.

## Safety

- Nothing here discards uncommitted work without asking. When git refuses a switch because it would overwrite changes, you are asked what to do with them.
- Deleting a branch always asks. The question says how many commits no other branch or tag has.
- Deleting on a remote says that it affects everyone.
- A branch checked out in another worktree cannot be switched to or deleted.

## More

[git-history.md](git-history.md): fetch, pull, push, rebase, reset, cherry-pick, revert, conflicts.

## Not yet

Blame, gutter change markers, a three-way merge view, filtering the log by author or path, a list of stashes.
