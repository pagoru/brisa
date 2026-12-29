# Brisa issues

This orphan branch holds Brisa's bugs and feature requests as Markdown files, written for AI agents. Brisa is built only by agents, so every issue must be complete enough to act on without asking questions. Code lives on `master`; see [docs/issues.md](https://github.com/pagoru/brisa/blob/master/docs/issues.md).

## Layout

- `TEMPLATE.md`: copy this to file an issue.
- `INDEX.md`: one row per issue.
- `open/`: issues that are `open` or `in-progress`.
- `closed/`: issues that are `done`, `wontfix` or `duplicate`.
- `images/`: screenshots and mockups that issues link.

## Filing (anyone)

1. Copy `TEMPLATE.md` to `open/<id>-<slug>.md`. `<id>` is the next free number in `INDEX.md`, four digits (`0001`), `<slug>` is kebab-case.
2. Fill every front matter field and section. Delete none; write `n/a` if empty.
3. Add a row to `INDEX.md`. Commit and push to `issues`. If the push is rejected, pull, renumber if the id was taken, and push again.

One problem per file. Keep each file under 4 KB. Images go in `images/` and are linked as `![what it shows](../images/name.png)`; attach no other binaries.

## Picking up (agents)

1. Pull. Choose the `open` issue with the highest `priority` (p0 first), then the lowest id.
2. Set `status: in-progress`, `assignee`, and the `INDEX.md` row. Push. If rejected, pull and choose again.
3. Work on a branch from `master`, with tests and doc updates. Open a pull request naming the issue id.
4. If the issue is unclear or cannot be reproduced, add a `## Notes` entry, set `status: open`, clear `assignee`, and stop.

## Closing

After the pull request merges: set `status` to `done`, add `resolution: PR #<n>`, `git mv` the file to `closed/`, and update `INDEX.md`. Use `wontfix` or `duplicate` (with `resolution: duplicate of <id>`) when it applies.

## Fields

`id`, `type` (bug|feature), `status` (open|in-progress|done|wontfix|duplicate), `priority` (p0 blocker, p1 high, p2 normal, p3 low), `area` (editor|git|terminal|preview|rail|settings|install|docs|other), `summary` (one line), `assignee`, `resolution`, `created` (YYYY-MM-DD).
