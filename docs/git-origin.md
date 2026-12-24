# Add origin from GitHub

A project folder with no `origin` remote gets **Add origin from GitHub…** in the [Changes and Log cards](git.md): as a bar above Changes, or, when the folder is not a repository at all, as the only button.

## Steps

1. If needed, `git init` runs first.
2. Pick **Existing repository** (search your repositories, or paste `owner/name` or an HTTPS or SSH address) or **Create new** (name, private by default, made with `gh repo create`).
3. Optionally **Push after adding**: the usual [push](git-history.md) confirmation shows what goes out, then the branch is pushed with upstream set.

Brisa runs `git remote add origin <address>`. It refuses when `origin` exists already; change that in a terminal.

Listing and creating repositories needs the GitHub CLI signed in (`gh auth login`). Pasting an address does not. Sign-in for git itself is the system's (credential helper or SSH key); Brisa stores no tokens.

New projects can start from GitHub too: [new-project.md](new-project.md).

## Code

`git_add_origin` in `app/core/src/projects.rs`, `github_create_repo` in `sync_github.rs`, and `plugins/brisa/git/src/OriginDialog.tsx`.
