# Search

WebStorm's searches and keys. All leave `.idea` out; the project-wide ones also leave out what a `.gitignore` ignores, with or without git.

## Everywhere (double Shift)

One popup for file names, actions and text. Tap Shift twice, or use the magnifier in the title bar. Tab and Shift+Tab move between its tabs, Up and Down choose, Enter opens, Esc closes.

| Tab | Finds | Opens on it |
| --- | --- | --- |
| All | A few of each, files first | Double Shift |
| Files | File names | Cmd+Shift+O |
| Actions | Menu and card commands, tasks, projects | Cmd+Shift+A |
| Text | Text in files, ignoring case | |

- File names are fuzzy: `EC` or `edcard` find `EditorCard.tsx`. Folders work (`sync/store`), and `name:12` or `name:12:5` opens at that line and column.
- Selected text on one line becomes the query, as in the file bar.
- With nothing typed, All and Files list the open files.
- All searches text from three letters, Text from two.
- Only two taps of Shift alone count: another key, a click or the wheel cancels, so typing capitals never opens it. It does not work while the page inside the Web Preview has the focus.

## In the file (Cmd+F, Cmd+R)

A bar above the text. Cmd+F finds, Cmd+R also shows the replace row. With `editor.findShowsReplace` on ([settings](settings.md)), Cmd+F shows it too, with the cursor still in the find field. Selected text becomes the query.

- Enter or Cmd+G goes to the next match, Shift+Enter or Shift+Cmd+G to the previous one.
- Tab moves to the replacement; Enter there replaces one match. **Replace all** does the whole file.
- Esc closes.

The count stops at 1000.

## In the project (Cmd+Shift+F)

A popup with matches grouped by file. Up and Down choose, Enter or a click opens the file with the match selected, Esc closes. The query stays for next time.

- It reads the disk: with auto save off, unsaved text is not searched.
- `search.rs` reads with 4 threads. The file list is kept until a change, 10 s at most (`listing.rs`).
- Skipped: binary and non-UTF-8 files, links, files over 2 MB.
- Shows the first 1000 matches, from at most 20,000 files.
- A match cannot span lines. No project-wide replace or file mask yet.

## Recent files

**Recent Files**, in Search actions and on Ctrl+E in the [Eclipse keymap](shortcuts.md#keymaps), lists the last 50 files opened in the project, most recent first. The one before the current file is chosen, so Enter goes back to it. Typing filters, in the same order. It is kept per project in the app's local storage and follows renames; deleted files are left out. Code: `app/client/recentFiles.ts`.

## Folder limit

Find in Files, and the Files and Text parts of Search Everywhere, can look inside one folder only. Use **Folder: whole project** under the search field: type to filter the project's folders, Enter or a click picks one, **Whole project** or ✕ clears it. While set, the button shows the folder in the accent color. The Tasks card, the header task menu and the Actions tab use the same folder: they only list tasks from `package.json` and `deno.json` files inside it. So does the [HTTP Requests card](http-requests.md). In the file tree, right click a folder and pick **Filter from Here** (or **Clear Folder Filter**); the chosen folder is tinted and everything inside it softly. The funnel button [shows only that folder](files-filter.md).

It is saved per project (in the app's local storage, keyed by the project path) and stays after closing the popup or the project, until cleared. Both popups share it.

## Options

| Button | Keys | Meaning |
| --- | --- | --- |
| Cc | Option+Cmd+C | Match case |
| W | Option+Cmd+W | Whole words |
| .* | Option+Cmd+X | Regular expression |

In a search field, Option+Cmd+W toggles this instead of closing tabs. Regular expressions are JavaScript's in the file bar and [Rust's](https://docs.rs/regex) in the project search, which has no look-around or backreferences.

## Code

`app/client/editor/find.ts` (file bar), `app/client/find/` (popups, options, double Shift), `app/client/search.ts` (name ranking), `app/core/src/search.rs`.
