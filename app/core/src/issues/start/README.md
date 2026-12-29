# Issues

This branch holds the project's issues as Markdown files. It shares no history with the code. Brisa's Issues card reads and writes it, and so can anyone with git.

- `TEMPLATE.md`: copy this to file an issue. Brisa makes its form from it: change its fields and sections to fit the project.
- `INDEX.md`: one row per issue.
- `open/`: issues that are `open` or `in-progress`.
- `closed/`: issues that are `done`, `wontfix` or `duplicate`.
- `images/`: screenshots and mockups, linked from an issue as `![what it shows](../images/name.png)`.

## Filing by hand

1. Pull. Copy `TEMPLATE.md` to `open/<id>-<slug>.md`. The id is one more than the highest in use, four digits (`0001`).
2. Fill in the fields and sections. Write `n/a` where there is nothing to say.
3. Add a row to `INDEX.md`, commit and push. If the push is rejected, pull, take the next id if yours was taken, and push again.

## Closing

Set `status` and `resolution`, move the file to `closed/` and update its row in `INDEX.md`.
