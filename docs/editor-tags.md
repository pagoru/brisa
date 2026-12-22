# Auto-close tags

In HTML, JSX and TSX (including components like `<Button`):

- Typing `>` after an opening tag adds the closing tag, with the cursor between: `<div>|</div>`. Typing `/` after `</` completes the name. HTML skips void elements. This comes from CodeMirror's `autoCloseTags`.
- Typing `/` right after `<Button` makes `<Button | />`, cursor in the gap for attributes. After attributes it just closes: `<Button a="1" />`. In plain HTML only void elements (`<br`, `<img`) do this.
- Inside strings, only [HTML](html-strings.md) gets this. Nothing happens in comments, attribute values or `{}` expressions.

Plain `.js` files have no JSX grammar yet, so they get none of this. Code: `editor/selfClose.ts`, test `selfClose.test.ts`.
