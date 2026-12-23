---
id: "0126"
type: feature
status: done
priority: p1
area: install
summary: Say what a commit is before installing it, and install only commits of the repository's own branches and releases
assignee: "Claude"
resolution: "PR #367"
created: 2026-12-23
---

## Description

The question of a `brisa://update` link names only the first characters of a hash. It should say what will be installed.

## Steps to reproduce

n/a

## Expected

The question shows the title, author and branch. A commit that is on no branch or release of the repository is refused, in the link, Settings and `brisa --install`.

## Actual

n/a

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The question shows title, author, branch and short hash.
- [x] A commit on no branch or release is refused with a clear message.
- [x] A branch with an open pull request still installs.
- [x] Docs updated.

## Notes

n/a
