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

CSS, HTML, TOML, Markdown, Rust and shell follow WebStorm's colors for each language. In JSON and YAML each value type has its own color: purple keys, green text (unquoted YAML too), blue numbers, orange booleans and olive `null`. Markdown fenced blocks are colored by their language.

Gaps: shell function names, Rust doc comments, and no inlay type hints.

Code: `app/client/editor/syntax.ts` (per language), `jsTokens.ts`, `yamlTokens.ts`, `typeColors.ts`, and `app/core/types/colors.ts`. Tests: `editor/highlight.test.ts` and `jsTokens.test.ts`.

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

The popups below are for TypeScript and JavaScript.

## Completion

- Opens after a dot or while typing a name. Ctrl+Space asks for it at an unfinished name such as `i18n.langua`; Cmd+Space does too on macOS when Spotlight does not take it.
- Each row has a round icon for its kind (method, function, property, variable, class, interface, type, enum), the name with the typed letters in bold, its parameters, and its type at the right.
- The selected row's signature and documentation show beside the list.
- Letters can skip: `gEBI` finds `getElementById`.
- Enter or Tab inserts. Esc closes.

Only the first 40 rows get parameters and a type, to stay fast.

Ctrl+Space also offers names that are not imported yet, from the project's libraries and from its own TS/JS files (exported consts, functions, classes, types, interfaces, enums, defaults). Choosing one adds the import: it joins an existing import from the same module, or goes after the last import, in the file's quote style. The path is the shortest one: a tsconfig alias such as `shared/...` over a deep `../../..` path, and `./` for a neighbor. The files are read only when Ctrl+Space asks, and the list is rebuilt after a file change.

Code: `app/client/editor/completion.ts`, and `app/core/types/main.ts` for the service.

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

## Auto-close tags

In HTML, JSX and TSX (including components like `<Button`):

- Typing `>` after an opening tag adds the closing tag, with the cursor between: `<div>|</div>`. Typing `/` after `</` completes the name. HTML skips void elements. This comes from CodeMirror's `autoCloseTags`.
- Typing `/` right after `<Button` makes `<Button | />`, cursor in the gap for attributes. After attributes it just closes: `<Button a="1" />`. In plain HTML only void elements (`<br`, `<img`) do this.
- Nothing happens inside strings, comments, attribute values or `{}` expressions.

Plain `.js` files have no JSX grammar yet, so they get none of this. Code: `editor/selfClose.ts`, test `selfClose.test.ts`.
