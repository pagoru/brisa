# Editor

## Syntax colors

They follow WebStorm's Darcula scheme (Islands Darcula theme). In JavaScript and TypeScript:

- Orange: keywords, primitive types (`number`, `string`...), `undefined`, commas and semicolons.
- Yellow: functions, methods and components, where declared or called. Italic if static.
- Purple: properties, italic for static fields and enum members. Bold italic for imported, exported and global variables (`console`).
- Teal: type parameters.
- Olive: decorators. Green italic: `/** */` documentation comments. Addresses in comments are underlined.
- Class, interface and type names keep the text color, as in WebStorm.
- Matching brackets are yellow and bold on a green background.

The grammar colors the file at once and the TypeScript service refines it a moment later. The service also covers what the grammar cannot parse, such as generic signatures inside an interface.

CSS, HTML, TOML, Markdown, Rust, PHP, Lua and shell follow WebStorm's colors for each language. In JSON and YAML each value type has its own color: purple keys, green text (unquoted YAML too), blue numbers, orange booleans and olive `null`. Markdown fenced blocks are colored by their language. Headings and inline code have a background, and the selection is painted over it.

Gaps: shell function names, Rust doc comments, and no inlay type hints.

Code: `app/client/editor/syntax.ts` (per language), `selectedText.ts` (selection over backgrounds), `jsTokens.ts`, `yamlTokens.ts`, `typeColors.ts`, and `app/core/types/colors.ts`. Tests: `editor/highlight.test.ts` and `jsTokens.test.ts`.

## SQL inside strings

A SQL statement in a TypeScript, JavaScript, PHP or Rust string (templates, heredocs and raw strings too) has SQL colors, and completion offers SQL keywords in it, in the case you type.

- It needs the shape of a statement, such as `SELECT … FROM` or `UPDATE … SET`, so "Select an option" and "Update failed" stay strings. Case, leading spaces and comments do not matter.
- Interpolations (`${id}`, `$id`, Rust's `{}`) keep their own colors. Placeholders (`?`, `:name`, `$1`, `%s`) have one of their own.
- Drupal's tables in braces, such as `{users}`, count as names.
- A statement joined from several strings is colored only in the strings that look like one on their own.
- `editor.sqlInStrings` turns it off.

Code: `app/client/editor/sqlText.ts` (detection and tokens), `sqlStrings.ts` (finding the strings) and `sql.ts` (editor).

## HTML inside strings

See [html-strings.md](html-strings.md).

## Deprecated names

See [deprecated.md](deprecated.md).

## Env files

See [env-files.md](env-files.md).

## Color values

Color values are painted with their own color in every file:

- `#rgb`, `#rrggbb` with or without alpha, `0xrrggbb`, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`.
- Named colors like `tomato`, only where used as a color: a stylesheet value, or `color`, `background`, `fill`, `stroke`, `border` and similar. In JavaScript, TypeScript and JSON the name has to be quoted.
- The square before a color opens the system color picker. The new color keeps the notation, letter case and alpha; a named color becomes hex. `lab`, `lch`, `oklab` and `oklch` have no square.
- Settings > Editor turns off the highlight or just the picker.

CSS variables and preprocessor variables are not resolved.

Code: `app/client/editor/colors.ts` and `colorValues.ts`.

The popups below are for TypeScript and JavaScript. Rust, PHP and Lua have completion, hover, usages and rename through their [language server](language-servers.md).

## Completion

- Opens after a dot or while typing a name. Ctrl+Space asks for it at an unfinished name such as `i18n.langua`; Cmd+Space does too on macOS when Spotlight does not take it.
- Each row has a round icon for its kind (method, function, property, variable, class, interface, type, enum), the name with the typed letters in bold, its parameters, and its type at the right.
- The selected row's signature and documentation show beside the list.
- Letters can skip: `gEBI` finds `getElementById`.
- Enter or Tab inserts. Esc closes.

Only the first 40 rows get parameters and a type, to stay fast.

Ctrl+Space also offers names that are not imported yet, from the project's libraries and from its own TS/JS files (exported consts, functions, classes, types, interfaces, enums, defaults). Choosing one adds the import: it joins an existing import from the same module, or goes after the last import, in the file's quote style. The path is the shortest one: a tsconfig alias such as `shared/...` over a deep `../../..` path, and `./` for a neighbor. The path keeps the file's extension (`./a.ts`, `./b.js`, `./c.tsx`, `./d/index.ts`), never an extensionless one. The files are read only when Ctrl+Space asks, and the list is rebuilt after a file change.

`React` and `ReactDOM` are offered also when `react` or `react-dom` is listed without its `@types` package.

Code: `app/client/editor/completion.ts`, and `app/core/types/main.ts` for the service.

## Copied names

Pasting the name of something exported adds its import: see [paste-import.md](paste-import.md).

## Class names

See [class-names.md](class-names.md).

## Usages and rename

See [symbols.md](symbols.md).

## Hover

Resting the pointer on code shows its type and documentation below. An import path shows the module's top comment.

## Regular expressions

In JavaScript and TypeScript each part of a `/.../` literal has its own color: plain text (blue), groups (tan), character classes like `[a-z]`, `\d` and `.` (green), quantifiers (purple), anchors (orange, bold), escapes (teal), `|` (yellow, bold) and flags (olive). WebStorm uses fewer colors here.

Resting on a literal explains it in plain words, one row per part, indented inside groups. Pointing at a row marks that part in the pattern. An invalid pattern shows the error instead. It is worked out locally.

Patterns passed as strings to `new RegExp` and the find bar are not colored or explained.

Code: `app/client/editor/regex.ts` and `regexHover.ts`.

## Comments

See [editor-comments.md](editor-comments.md).

## Auto-close tags

See [editor-tags.md](editor-tags.md).
