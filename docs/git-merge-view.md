# Merge view

Settles a conflicted file, line by line. Open it with **Resolve Conflicts** in the bar on top of [Changes](git.md), or with **Resolve** on a file, its right-click menu or a double-click. Part of [conflicts](git-history.md#conflicts).

**Resolve Conflicts** goes through every conflicted file: **Previous** and **Next** in the title bar move between them, and each keeps what was decided in it until the view closes. Settling a file goes on to the next one. **Resolve** opens only that file, without those buttons.

## Columns

| Column | What it is |
| --- | --- |
| Left | Your branch, read-only. In a rebase, the branch you rebase onto |
| Result | Editable. Starts from the common ancestor, with nothing applied |
| Right | What comes in, read-only: the other branch, the commit, or the stash |

The three scroll together. A band joins each change to its place in the result: red is a conflict, blue changed lines, green added, gray deleted. What is settled turns faint.

## Deciding

- `»` and `«` apply a change, `✕` ignores it. In a conflict both sides can be applied: the second goes below the first (diagonal arrow).
- The same change on both sides needs one decision.
- **Apply non-conflicting changes** takes those of the left, the right or all.
- The arrows go to the previous or next open change or conflict. F7 and ⇧F7 do it for changes.
- **Accept Left** and **Accept Right** replace the whole result.
- Undo takes back decisions and text together, one step at a time.

**Apply** writes the file and stages it. It asks first if something is still open; there the file keeps the text in the middle. **Cancel** closes the view, and asks if a result changed in any file. After the last conflict, Brisa offers to continue the merge or rebase.

## Special cases

- Files without lines to merge (binary, links, submodules) or deleted on one side open with both versions beside each other, with **Use Left** and **Use Right**. Images are drawn, with their dimensions; text is shown as text; of anything else, what can be read of the first 64 KB. Each side has its size.
- Added on both sides (no common ancestor): the result starts from the lines both have, and every difference is a conflict.
- A file already edited by hand asks before starting again. It is noticed when the file has lines from neither side or no conflict markers, so picking only one side by hand in some conflicts is not.
- Line endings and a missing last line break are kept.

## Code

- `core/src/git/history.rs`: `git_conflict` reads git's three versions (`:1:`, `:2:`, `:3:`) as they would be on disk, `git_save_merge` writes and stages. It refuses if the conflict is not the one that was opened.
- `plugins/brisa/git/src/merge3.ts`: the three-way comparison, no UI. Changes that overlap or touch are one conflict.
- `plugins/brisa/git/src/mergeState.ts`: the decisions, kept in the editor's state so undo covers them.
- `plugins/brisa/git/src/MergeDialog.tsx`, `MergeLinks.tsx`, `mergeScroll.ts`, `merge.css`: the view.
- `plugins/brisa/git/src/PickDialog.tsx`: the two versions of a file without lines. `git_conflict_bytes` reads an image.
- `plugins/brisa/git/src/Conflicts.tsx`: opens either, moves between files, offers to continue.
