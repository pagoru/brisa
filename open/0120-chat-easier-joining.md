---
id: "0120"
type: feature
status: in-progress
priority: p2
area: other
summary: "Chat: an invitation accepted on GitHub's page still works, and chats reach the account's other computers by themselves"
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

Asked for on 2026-12-23, after the encrypted chat (0094):

- Someone who accepts the repository invitation on GitHub, or from its email, no longer sees it in Brisa and cannot join.
- A second computer needs a menu on both computers and six digits. It should sync by itself for the same GitHub account.

## Steps to reproduce

n/a

## Expected

- Brisa also looks into the repositories that the account can already read.
- A computer that finds chats of its account asks for them, and one that has them answers, without anybody confirming. They need not be on at the same time.

## Actual

n/a

## Environment

n/a

## Acceptance criteria

- [ ] An invitation accepted on GitHub shows in the Chat card and can be joined.
- [ ] Chats arrive on another computer of the account, also those that begin later.
- [ ] Nobody but the account itself can ask or answer.
- [ ] Docs updated.

## Notes

Whoever gets into the GitHub account can get its chats this way. The computer that gave them says so.
