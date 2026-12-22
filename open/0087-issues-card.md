---
id: "0087"
type: feature
status: in-progress
priority: p2
area: other
summary: "Issues card: see the issues of the project's `issues` branch by status, and file and update them inside Brisa"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Issues are Markdown files on the `issues` branch, so seeing or filing one takes a checkout of that branch or GitHub. Wanted: a card that lists the pending, in-progress and done ones, and creates new ones.

A mock comes first; no app code until the user approves it. Mock: project files `issues-card/`.

## Steps to reproduce

n/a

## Expected

**Card**, opened from the rail and Search actions
- The list is grouped by status, with counts. Open ones are in the order agents pick them (priority, then id), closed ones newest first. A filter searches id, text and fields.
- The selected issue is shown as rendered Markdown, with its status, priority, type and area as menus.
- **New Issue** is a form made from `TEMPLATE.md`: its sections, and its allowed field values.

**Git**
- The core reads `origin/issues` and commits to it without a checkout, so the work tree, the current branch and any other worktree are not touched.
- The number is chosen when it is sent, not when the form opens: fetch, take the next free number, commit, push. When the push is refused, fetch and take the next number again.
- Changing a status also moves the file between `open/` and `closed/` and updates `INDEX.md`, in one commit. Done asks for the resolution.
- Offline, a new issue waits on this computer without a number and is sent later.
- Two issues with one number (0020 and 0067 today, and 0086 for a minute while this was filed, from pushes that bypassed the check) are marked.

**Projects without the branch**: the card says so and offers to create it, with `README.md`, `TEMPLATE.md` and `INDEX.md`. Nothing is created before that button is pressed.

## Actual

Brisa knows nothing about issues.

## Environment

- Brisa version / commit: master 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The mock is approved and the card matches it.
- [ ] Two clones filing at once get different numbers (test with a local bare remote).
- [ ] An issue someone else changed meanwhile is reported, not overwritten.
- [ ] Works with no remote, and says why when the project is not a git repository.
- [ ] Docs updated (`docs/issues.md`, `docs/rail.md`).

## Notes

2026-12-22: "issues" was read as this branch, not GitHub Issues. To confirm with the user.
