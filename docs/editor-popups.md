# Editor popups

Hover docs, error and warning tooltips, and signature help share one card style (issue 0051).

## Hover docs

`editor/hover.ts` builds the card: a kind icon and name, a kind badge (and `deprecated`), the colored signature, the Markdown of the JSDoc/TSDoc text, then sections: Parameters (a grid), Returns, Throws, See, Example (highlighted like the editor), and a yellow Deprecated note. Colors come from the active scheme's `--syn-*` variables.

## Errors and warnings

`editor/typescript.ts` `diagnosticCard`: a stripe in the severity color, badges for the severity, source (`ts`) and rule (`TS2339`), and quoted names set as code. Quick fixes are rows below the message; click or use Alt+Enter as before.

## Signature help

`editor/signature.ts`: typing `(` or `,` in a call asks the type service (`signature`) and shows the signature above the caret with the current parameter marked, and its doc below. Up and Down switch overloads, Esc closes. It follows the caret while open.

## Not yet

Rust and PHP language servers keep their text popups; markdown from them goes through the same card in a later change.
