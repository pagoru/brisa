# Replace in Files

Cmd+Shift+R (Ctrl+Shift+H in the Eclipse keymap), **Replace in Files** in Search actions, or the **Replace** button of [Find in Files](search.md#in-the-project-cmdshiftf-cmdshiftr). It takes the same query, options and folder.

- Each match shows its line before (red) and after (green). Untick a match, or use **None** of a file, to leave it as it is.
- With the regular expression option, `$1` or `${name}` in the new text is a group of the pattern, and `$$` a dollar. Without it, the text goes as it is.
- **Replace** asks first, with the number of matches and files. Only what is ticked in the list is replaced. With more than 1000 matches it says so, and then shows the ones after them: what was replaced is not searched again. With all of them unticked, **Next Matches** goes on without replacing.

## File mask

Names with `*` and `?`, with commas between them: `*.php, *.blade.php`. `!` leaves files out: `*.ts, !*.test.ts`. With a `/` it is about the path from the project: `src/**/*.css`. Capitals do not matter. It limits finding too.

## What is written

- All the files, or none when one cannot be written or saved. A file that another program changes at the same time counts as one.
- Open editors change in place, also with text that is not saved yet, and each can undo. Closed files have no undo here: use git.
- It searches once more before writing. If anything changed since, nothing is replaced and the new matches show.
- The changed text is not formatted, also with format on save. Line endings stay. Binary, ignored and big files are left alone, as in the search.

## Code

`app/core/src/search.rs` (matches, groups, mask), `app/client/find/replace.ts` (the new text), `app/client/editor/writeAll.ts` (all or none, also for Rename Symbol), `app/client/find/FindInFiles.tsx`.
