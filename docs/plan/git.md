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

**Run the `git` command line for everything** (chosen over `gix` and `git2`):

- Hooks, credential helpers, SSH, signing, `.gitattributes` and user config behave exactly as in the terminal. Libraries cover these only partly.
- Rebase, interactive rebase, cherry-pick and stash exist as commands; `git2` does little of this and `gix` less.
- Little code and no new dependencies. Machine formats (`--porcelain=v2`, `-z`, custom `--format`) are stable to parse.
- Fast enough: a status or a page of the log is one short process. Move reads to `gix` only if a large repository proves otherwise.

Also:

- Reads use `--no-optional-locks`, so refreshing does not wake the file watcher.
- Git looks for changed files itself (`core.fsmonitor` is off), reads check no signatures, and automatic fetches run no hooks.
- Writes never wait for a prompt or an editor.
- Git hooks run with the pinned toolchain ([project-config.md](project-config.md)), once that exists.
- Credentials come from the user's existing git config and credential helper; the IDE stores none.
