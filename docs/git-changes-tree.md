# Changes tree

The Changes card groups files by folder, as the file tree does. Setting **Changes as a tree** (`git.changesTree`, default on) turns it off for a flat list.

- Each folder has a tri-state checkbox: all, some or none of the files under it. Click it to select or deselect the whole folder; single files and hunk selection work as before.
- A folder holding only one folder is joined with it (`app/client`). Folders list before files, each sorted by name, and show how many files they hold.
- Click a folder to fold it. Folded folders are remembered per project.
- Right-click a folder: **Select All**, **Deselect All**, **Stage**, **Unstage**, **Restore…**. Restore asks first, then restores every tracked change under the folder (staged ones too); new files that were added are deleted, untracked files stay.
- Commit takes the checked files, so a checked folder commits everything under it.

Code: `app/client/git/changeTree.ts` builds the rows (tested in `changeTree.test.ts`), `Changes.tsx` draws them.

## Resize and update branches

- Drag the divider between the file list and the diff to resize the list (double-click resets); the width is saved per project, as in Log.
- **Pull ▾ > Update Other Branches** (Changes and Log) fetches, then fast-forwards every local branch that is only behind its upstream. The current branch, branches checked out in another worktree, and branches with local commits are left alone. In Log, right-click a local branch > **Update** does one.
