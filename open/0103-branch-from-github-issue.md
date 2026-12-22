---
id: "0103"
type: feature
status: in-progress
priority: p2
area: git
summary: "Create a branch from a GitHub issue in the Issues card, named as GitHub does, and check it out"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Starting work on a GitHub issue takes a visit to GitHub or typing the branch's name. Wanted: a button in the issue that does it, as "Create a branch" does on GitHub.

## Steps to reproduce

n/a

## Expected

- **Create Branch** in an open or closed GitHub issue of the Issues card (0087). Not in the Brisa tab.
- It asks for the name, filled in as GitHub names it (`1295-redo-the-web-with-tailwind`), and the branch to start from, the repository's default one at first.
- The branch is created on GitHub, linked to the issue, and checked out.
- When the issue has a branch already, the button checks that one out.

## Actual

n/a

## Environment

n/a

## Acceptance criteria

- [ ] An unchanged name is left to GitHub, so that long titles are cut exactly as GitHub does.
- [ ] Uncommitted changes in the way offer to stash or discard, like any checkout.
- [ ] Works on a real repository.
- [ ] Docs updated (`docs/issues-card.md`).

## Notes

GitHub does not document where it cuts a long name. Mock: project files `issues-card/`.
