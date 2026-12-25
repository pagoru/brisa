# Colors of a diff

A diff has the colors of the Editor card everywhere: side by side and unified in Changes, a commit in Log, the history of a file and the recovery dialog. Green and red are only behind the lines, so they never change the color of the code.

- **Side by side** is two editors, so it has everything an editor has.
- The rest is drawn by `app/client/git/DiffView.tsx`. `diffColors.ts` runs the same steps as the editor over the whole file, before and after the change: the grammar, then the names of TypeScript, PHP and YAML, SQL and HTML in strings, and what the type service says. The lines of the diff take their pieces from there. A hunk alone is not enough, as it may start inside a comment, or after the `<?php`.
- The text of a file in a commit comes from the command `git_text_at`. When the text cannot be read, or has more than a million characters, the lines of the hunks are colored alone.
- The old side has no colors of the type service, which only knows the file as it is.
- The code shows at once without colors, and gets them when they are ready.

A color added to the editor (a theme such as `jsTheme`) also goes in the list of `addStyles`, and its marks in `colorsOf`.

Tests: `app/client/git/diffLines.test.ts`.
