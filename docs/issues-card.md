# Issues card

Lists, files and updates issues without leaving Brisa. Open it with the bug on the [rail](rail.md) or **Show Issues** in Search actions. It has two tabs:

- **owner/name**: the issues of the project's GitHub repository. Only when `origin` is on github.com.
- **Brisa**: Markdown files on the repository's `issues` branch, with any host or none.

Each lists issues by status, with a filter, and shows the picked one beside the list, or instead of it in a narrow card. What you are writing stays while you look at another issue or tab.

## Brisa tab

- Open issues are in the order agents pick them ([issues.md](issues.md)): priority, then number. Closed ones start at the newest. The filter takes words, a number, or a field's value such as `p1` or `bug`.
- **New Issue** is made from the branch's `TEMPLATE.md`: its `## ` sections, and a menu for each field with choices (`type: bug # bug | feature`). Sections that say `(bugs` show for bugs only. What stays empty is written as `n/a`.
- A status change moves the file between `open/` and `closed/` and updates `INDEX.md`. In Progress sets the assignee to your git name, Open clears it, and closing asks for the resolution.
- A yellow mark means two issues have the same number, which happens to those filed by hand.
- Without the branch, **Create Issues Branch** makes it, with a template you can change. Nothing is created before. When the remote cannot be read and nothing was fetched yet, it shows what git said instead.

### How it is written

Nothing is checked out. Issues are read from the last fetched commit, and a change builds the next commit in a temporary index. Your files, your current branch and a local `issues` branch are not touched. Push hooks are skipped: they are about the code.

A new issue has no number until it is sent: fetch, take the next number, commit, push. If someone pushed first, the remote refuses and it starts over, so two people never get the same one. An edit is refused when someone else changed that issue meanwhile.

Offline, a new issue waits in the app's data folder (`issues-waiting`) and is sent at the next fetch. Other changes need the network. The branch is fetched when the card opens, when you come back to the window and every 5 minutes.

Without a remote, commits go to the local `issues` branch, unless a worktree has it checked out.

[Images](issues-images.md) can be added to an issue.

## GitHub tab

Uses the `gh` sign-in of [github-account.md](github-account.md), and offers it when there is none. Read, comment, create, edit, set labels, close (completed or not planned) and reopen.

- **Create Branch** makes a branch on GitHub, linked to the issue, and checks it out. It starts from the default branch unless you pick another. An unchanged name is left to GitHub (`1295-redo-the-web-with-tailwind`), which can cut a long title shorter than shown. Changes in the way are asked about, as in [any checkout](git.md). Once `origin` or this computer has a branch that starts with the issue's number, also after a folder (`feat/1295-…`), the button checks that one out.
- Loads the newest 100 open and 100 closed ones; **Load Older Issues** gets more. The filter only looks at those.
- Refreshed when it shows, when you come back to the window and every 5 minutes. When GitHub cannot be reached the last list stays.
- Images do not load, assignees and milestones cannot be changed, and issue forms are ignored: use the arrow, which opens the issue on GitHub.
- A repository with its issues turned off says so.

## Code

`app/core/src/issues/`: `branch.rs` (git), `text.rs` (front matter and index), `github.rs`, `start/` (the files of a new branch), `tests.rs` (clones of one remote, some filing at once). `plugins/brisa/issues/src/`: `BranchIssues.tsx`, `GithubIssues.tsx`, `BranchButton.tsx`, and `parse.ts` for the template.
