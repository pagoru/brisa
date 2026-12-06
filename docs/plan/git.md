# Git

Required (D6). Goal: the everyday JetBrains git flow, simple and fast.

## Phase 1 (daily basics)

- File tree and tab colors for changed, new, ignored and conflicted files.
- Gutter markers for changed lines, click to see or revert the change.
- **Commit panel** (like JetBrains' non-modal commit): changed files with checkboxes, message box, Commit and Commit and Push buttons, amend toggle.
- Side-by-side and inline diff views.
- Push, pull (with rebase option), fetch.
- Branch widget in the toolbar: current branch, checkout, new branch, recent branches.
- Stash and unstash ("shelve" in JetBrains terms).

## Phase 2

- Log view with graph, filter by branch/author/path.
- Blame (annotate) in the gutter.
- Three-way merge conflict tool.
- Interactive rebase UI, cherry-pick, revert.

## Implementation notes

- Run the `git` CLI for writes (commit, push, rebase) so behavior and hooks match the terminal.
- Use `gix` or `git status --porcelain=v2` for fast status refresh, triggered by file watching.
- Git hooks run with the pinned toolchain ([project-config.md](project-config.md)).
- Credentials come from the user's existing git config and credential helper; the IDE stores none.
