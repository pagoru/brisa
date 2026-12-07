# Search

Three searches, with WebStorm's keys. All leave `.idea` out; the project-wide ones also leave out what a `.gitignore` ignores, with or without git.

## In the file (Cmd+F, Cmd+R)

A bar above the text. Cmd+F finds, Cmd+R also shows the replace row. Selected text becomes the query.

- Enter or Cmd+G goes to the next match, Shift+Enter or Shift+Cmd+G to the previous one.
- Tab moves to the replacement; Enter there replaces one match. **Replace all** does the whole file.
- Esc closes.

The count stops at 1000.

## In the project (Cmd+Shift+F)

A popup with matches grouped by file. Up and Down choose, Enter or a click opens the file with the match selected, Esc closes. The query stays for next time.

- It reads the files on disk, so with auto save off, unsaved text is not searched.
- Skipped: binary and non-UTF-8 files, links, files over 2 MB.
- Shows the first 1000 matches, from at most 20,000 files.
- A match cannot span lines. There is no project-wide replace or file mask yet.

## File names (Cmd+Shift+O)

Fuzzy: `EC` or `edcard` find `EditorCard.tsx`. Folders work (`sync/store`), and `name:12` or `name:12:5` opens at that line and column.

## Options

| Button | Keys | Meaning |
| --- | --- | --- |
| Cc | Option+Cmd+C | Match case |
| W | Option+Cmd+W | Whole words |
| .* | Option+Cmd+X | Regular expression |

In a search field, Option+Cmd+W toggles this instead of closing tabs. Regular expressions are JavaScript's in the file bar and [Rust's](https://docs.rs/regex) in the project search, which has no look-around or backreferences.

## Code

`app/client/editor/find.ts` (file bar), `app/client/find/` (popup and options), `app/client/search.ts` (name ranking), `app/core/src/search.rs`.
