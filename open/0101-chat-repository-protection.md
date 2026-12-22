---
id: "0101"
type: feature
status: open
priority: p3
area: other
summary: "The chat survives someone deleting branches or commits of its repository"
assignee: ""
resolution: ""
created: 2026-12-22
---

## Description

Asked for on 2026-12-22 for the encrypted chat (0094): protect the repository from being destroyed by a commit or by removed commits. **Design only; do not build until the user says go.** Mock and protocol: https://claude.ai/artifact/6iD8JxJJu8HKkcDsTBZZF6

## Steps to reproduce

n/a

## Expected

- Every computer keeps a full copy. Fetch without `+`, so a branch that goes back or is replaced is refused, unless only expired messages are missing.
- The first Brisa to notice pushes the same commits again, also for someone who is away (`--force-with-lease`). Signatures stop it from altering them.
- Only branches of known members are fetched, with a size limit per object.
- The card says who did it, from `GET /repos/{owner}/{repo}/activity`, with Remove. The name may be missing for people with a deploy key.
- If the owner's plan allows rulesets in private repositories (GitHub Pro and above), turn on the ones against deleting branches and force pushes, except for the administrator, whose Brisa then removes expired messages.
- If the whole repository is gone, any member can put their copy in a new one.

## Actual

No chat yet.

## Environment

- Brisa version / commit: 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A deleted, shortened or replaced branch comes back with the same commits, with its author offline.
- [ ] Two Brisas that repair at once do not fight.
- [ ] Junk branches and huge files are not downloaded.
- [ ] Docs updated.

## Notes

Needs 0094. Tried on 2026-12-22 with plain git on a local repository: refusing the change and restoring the commits worked for all three cases.
