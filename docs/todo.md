# TODO comments

The **TODO** card (rail, or **Show TODO** in Search actions) lists the `TODO` and `FIXME` comments of the project by file.

## What counts

- The word in capitals, whole, at the start of a comment line: `//TODO`, `// TODO: x`, `// TODO(ann): x`. The name in brackets shows at the right.
- `@todo` in doc comments, listed as TODO.
- The next comment lines, when they are indented deeper than the word, belong to it.

Only comments count, by the language of the file. A "TODO" in a string is not listed.

| Comments | Files |
| --- | --- |
| `//` and `/* */` | JavaScript, TypeScript, JSX, JSONC, SCSS, Less, Rust, Go, Java, Kotlin, Swift, C, C++, C#, Dart |
| `/* */` | CSS |
| `//`, `#`, `/* */`, `<!-- -->` | PHP |
| `<!-- -->`, `//`, `/* */` | HTML, Vue, Svelte |
| `<!-- -->` | Markdown, XML, SVG |
| `--`, `/* */` | SQL |
| `--`, `--[[ ]]` | Lua |
| `#` | Python, Ruby, shell, YAML, TOML, `.env`, `.http`, Dockerfile, Makefile, ignore files |

A comment inside `${}` in a template string is not found. To add a language, add a line to `LANGUAGES` in `scan.ts`, a test and a row here.

## The card

- Tabs All, TODO and FIXME with counts, a filter (text, name or file) and **This File**, for the file open in the editor.
- A click opens the file with the comment selected. Up, Down and Enter work too. A click on a file folds it.

## In the editor

The comment gets its own color from the word on: `--todo` and `--fixme` in `tokens.css`, the same with every color scheme.

## How they are found

- The core lists the project's files as Find in Files does (nothing that git ignores, no binary files), up to 1 MB each, and says which hold one of the words. It reads a file again only when its date or size changed.
- The client reads those files one at a time and scans them. It waits while someone types ([typing.md](typing.md)).
- Nothing is read while the card is out of sight. It looks again when it is shown and when files change.
- An open editor reports its own text 100 ms after a key, saved or not. Ignored files and files outside the project are colored but not listed.

Code: `plugins/brisa/todo/src/` (`scan.ts` finds them, with tests; `store.ts`, `marks.ts`, `TodoCard.tsx`), `app/core/src/todos.rs`.
