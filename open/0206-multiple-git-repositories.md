---
id: "0206"
type: feature
status: open
priority: p2
area: git
summary: Support several git repositories in different folders of a project
assignee: ""
resolution: ""
created: 2026-12-31
---

## Description

A project can hold several git repositories in different folders. Brisa works with only one, that of the project folder, so changes in the others cannot be seen or committed.

## Steps to reproduce

n/a

## Expected

- Brisa finds the repositories inside the project. By default it uses the one of the project folder, as today.
- A Settings page for the project lists the repositories found, by folder, with a switch for each. One that is off is left out of everything below.
- Changes groups files by repository, and a commit goes to the repository of its files.
- Log, branches, fetch, pull and push say which repository they act on and let it be chosen.
- Tree colors, change markers, file history and diffs use the repository each file belongs to.

## Actual

Git commands run from the project folder, for one repository.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] A project with a repository in its folder and two more inside shows the changes of those that are on.
- [ ] A project whose folder is not a repository, but has some inside, works too.
- [ ] Committing files of two repositories makes one commit in each, and says so first.
- [ ] Turning a repository off hides its changes, branches and colors, and it stops being fetched. The choice is kept per project.
- [ ] With a single repository nothing looks different.
- [ ] Looking for repositories skips ignored and dependency folders and does not slow down the start.
- [ ] Tests, and `docs/git.md` and `docs/settings.md` updated.

## Notes

- Code: `app/core/src/git/` (each command finds its repository with `rev-parse --show-toplevel` from the project folder), `plugins/brisa/git/src/`, `app/client/git/`, `app/client/TitleBar.tsx`.
- To decide: whether submodules and worktrees inside the project count. Suggested: submodules yes, off by default.
- It is large. It can be split in several pull requests: finding and settings, Changes, then Log and branches.
