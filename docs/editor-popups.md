# Editor popups

Hover docs, error and warning tooltips, and signature help share one card style (issue 0051).

## Hover docs

`editor/hover.ts` builds the card: a kind icon and name, a kind badge (and `deprecated`), the colored signature, the Markdown of the JSDoc/TSDoc text, then sections: Parameters (a grid), Returns, Throws, See, Example (highlighted like the editor), and a yellow Deprecated note. An import names its file by project path, by package path for a library (also in the Deno cache), or by `~/...` (`app/core/types/shortPath.ts`). Colors come from the active scheme's `--syn-*` variables.

## Errors and warnings

`editor/typescript.ts` `diagnosticCard`: a stripe in the severity color, badges for the severity, source (`ts`) and rule (`TS2339`), and quoted names set as code. Quick fixes are rows below the message; click or use Alt+Enter as before.

## Staying open (issue 0110)

A hover card stays open while the pointer is over the code it is about, over the card, or on its way to it (`editor/hoverGuard.ts`; 300 ms for a pointer that stops between them). Pressing the mouse in the card or selecting its text holds it open wherever the pointer goes: the copy shortcut copies the selection, and a click elsewhere, another key or a scroll closes it. Each error and warning also has a Copy button, shown while the pointer is over it, for the whole message.

## Signature help

`editor/signature.ts`: typing `(` or `,` in a call asks the type service (`signature`) and shows the signature above the caret with the current parameter marked, and its doc below. Up and Down switch overloads, Esc closes. It follows the caret while open.

## Completion

Package completion (registry.ts) shows its preview in the same card, and list headings use the same small caps.

The completion dialog (`editor/completionPanel.ts`) is one card: the list on the left (Local, Project files, Installed libraries, then a search section per registry with shimmer placeholders while it loads, badges `@std`/`JSR`/`npm`), the preview of the selected row on the right (package facts, what it adds to `deno.json`, Add import), and a footer with the keys in the accent color and the search progress or counts. CodeMirror still decides the rows, the selection and Tab; its own tooltip is hidden. Error and warning tooltips open below the text (`editor/lintHover.ts`) and flip above near the bottom of the window.

## JSDoc in the file

`editor/jsdoc.ts` draws each `/** */` block that sits right above code as the same card as the hover docs (`renderDocs` in `hover.ts`: Markdown with tables and lists, sections, Deprecated note), with the declaration's kind and name as header. It is a block replace decoration; while the selection touches the comment, or after Edit comment, the raw text shows. Setting `editor.renderJsdoc`: Off, Library files (default: node_modules, the Deno cache, `.d.ts`) or All files. TS/JS only.

## Long content (issue 0060)

Hover and error/warning cards scroll: CodeMirror shrinks the tooltip to the free space (capped at 70% of the window) and the tooltip scrolls with a thin scrollbar, staying open while the pointer is over it. The completion list and preview cap at the room above or below the text (`--cp-max`).
