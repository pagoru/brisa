# Word delete

Option+Backspace (Alt) and Ctrl+Backspace delete one chunk backward per press. Code: `app/client/editor/wordDelete.ts`.

1. Whitespace before the cursor is skipped. If it spans a line break, only that whitespace is deleted.
2. Then one chunk goes: a word with dotted parts (`setup.steps.title`), or a run of punctuation (`")}`).
3. If only indentation remains before the chunk on its line, that indentation goes too.

`<form` + newline + `   onCli|` becomes `<form` + newline. Off macOS, Ctrl+Backspace is word delete, so delete line is Ctrl+Y.
