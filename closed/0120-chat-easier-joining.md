---
id: "0120"
type: feature
status: done
priority: p2
area: other
summary: "Chat: an invitation accepted on GitHub's page still works, and chats reach the account's other computers after confirming a number"
assignee: "Claude"
resolution: "PR #365"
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
- A computer that finds chats of its account asks for them, and one that has them answers, once both showed the same number and the person confirmed it.

## Actual

n/a

## Environment

n/a

## Acceptance criteria

- [x] An invitation accepted on GitHub shows in the Chat card and can be joined.
- [x] Chats arrive on another computer of the account, also those that begin later.
- [x] Nobody but the account itself can ask or answer.
- [x] Docs updated.

## Notes

First it went without confirming. The number was asked for on 2026-12-23, so that a stolen GitHub sign-in is not enough.
