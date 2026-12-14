# Auto-close tags

In JSX, TSX and HTML files:

- Typing `/` right after an opening tag name or an attribute completes the tag: `<Button` becomes `<Button />`, with the caret before ` />` so attributes can follow. After a space it adds `/>`.
- Typing `>` adds the closing tag and leaves the caret between: `<div>|</div>`. Fragments work too. CodeMirror's own tag closers do this part.
- Void elements (`br`, `img`, `input` and the like) get no closing tag.
- Nothing happens inside strings, comments or unfinished attribute values, or when the tag already ends.

The syntax tree decides, so `a < b`, arrow functions and generics are left alone.

Code: `app/client/editor/selfClose.ts`, hooked in `setup.ts` ahead of the language.
