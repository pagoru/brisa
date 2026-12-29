# Issues

Issues are Markdown files on the orphan branch `issues`, not GitHub Issues or a GitHub Project. The branch holds no code. Its `README.md` explains the format, and `TEMPLATE.md` is the file to copy.

Brisa's [Issues card](issues-card.md) lists, files and updates them. By hand:

## Filing

1. Check out the `issues` branch (or edit on GitHub).
2. Copy `TEMPLATE.md` to `open/<id>-<slug>.md`, where `<id>` is the next number in `INDEX.md`, zero-padded to four digits.
3. Fill in the front matter and sections. Be concrete: one issue per problem.
4. Add a row to `INDEX.md` and commit directly to `issues`.

Images go in `images/` on that branch and are linked as `![what it shows](../images/name.png)`. To look at one: `git show origin/issues:images/name.png > /tmp/name.png`.

## How agents work an issue

Always start here, even for work a person asked for directly. Look in `open/` for an existing issue first. If none exists, file one (see Filing) before or together with the pull request, and link its id in the pull request.

1. Pick the open issue with the highest priority, then lowest id, that is not `in-progress`.
2. Set `status: in-progress` and `assignee` on the `issues` branch, then push. If the push fails, pull and pick again.
3. Fix it on a branch from `master`, named `<type>/<issue-id>-<slug>` (for example `fix/0001-minimize-freeze`; types: `feat`, `fix`, `docs`, `chore`). Add tests and update docs.
4. Open a pull request that names the issue id.
5. After it merges, move the file to `closed/`, set `status: done`, add `resolution` with the pull request number, and update `INDEX.md`.

Status values: `open`, `in-progress`, `done`, `wontfix`, `duplicate`. See the branch README for the full format.
