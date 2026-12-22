---
id: "0094"
type: feature
status: open
priority: p3
area: other
summary: "Encrypted chat between people who use Brisa: join with a link, messages sealed and carried by GitHub branches"
assignee: ""
resolution: ""
created: 2026-12-22
---

## Description

Asked for on 2026-12-22: people who use Brisa talk to each other in a card. They join with a link, messages are encrypted and go through a branch on GitHub, and Brisa polls for new ones.

**Design only for now. Do not build until the user says go.** The mock and the full protocol are on one page: https://claude.ai/artifact/6iD8JxJJu8HKkcDsTBZZF6 (tabs Mock and Protocol).

## Steps to reproduce

n/a

## Expected

Proposed protocol, waiting for approval:

- **Link = invitation, not the key.** `brisa://chat?join=…` opens Brisa, which always asks first; it can also be pasted in the card. Holds the repository, chat id and name, the owner's public signing key and a random secret. Works once, for 24 hours. A link must not be missed when it starts Brisa (docs/app-links.md).
- **Access to the private repository**, chosen per invitation: *anyone with the link* (a write deploy key in the link, replaced by the person's own key once in; the owner compares 6 digits from a commit-then-reveal exchange and lets them in) or *one GitHub account* (added as collaborator, accepted by the other Brisa, no digits). Removing a person removes the key or collaborator.
- **Repository** (chosen by the user): a private one, by default a new `brisa-chat`; any private one can be picked. Public ones are refused. One with other files allows only invitations by GitHub account, as a deploy key opens all of it.
- **Branches:** `c/<chat>/control` (members and keys, only owners write), `c/<chat>/d-<device>` (messages, only that computer writes, so pushes never collide), `c/<chat>/j-<invitation>` (requests to join).
- **Keys:** each computer has an Ed25519 and an X25519 pair, private halves in the keychain or `vault.rs`. A new chat key on every join or removal, sealed once per member. New people read from then on only.
- **Another computer of the same person** (asked for on 2026-12-22): it makes its own device keys and branch, and gets the person's key and all chat keys, old ones too, so conversations continue. Two ways: a one-time 10-minute link while both are on, with the same 6 digits compared, keys sealed to the new computer; or a file with a password (`vault.rs` format), also a backup. Nobody else approves it.
- **Messages:** padded, AES-256-GCM, signed, numbered, each naming the previous one and the messages its author had seen (the order on screen). `aws-lc-rs` covers all of it.
- **Polling:** 5 s in a live talk, 15 s in sight, 60 s hidden, backing off on errors. GitHub recommends at most 6 pushes per minute per repository, so close messages share a push. No typing marks or read marks.
- **Card:** a rail button with an unread dot; list of chats, people, invite, code from the editor's selection that opens at its lines, "Not sent" with a retry.
- Received text is never run, remote images never load, and file links open only inside the project.

Known limits: who pushes and when is visible; a removed person keeps what they received; no new key per message, so a stolen computer opens what its keys open; anyone with write access can delete branches (noticed, not prevented).

## Actual

No chat.

## Environment

- Brisa version / commit: 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The user said go.
- [ ] Two computers exchange messages and code; two sends at the same moment both arrive.
- [ ] A used or expired link is refused and its deploy key deleted; a link alone reads nothing.
- [ ] A second computer opens the earlier messages and both can write at once, added by code and by file.
- [ ] After a removal, that person's keys open no new message.
- [ ] Changed, replayed, missing or forged messages are shown as such, with tests.
- [ ] Someone who knows cryptography reviewed it before release.
- [ ] Docs updated.

## Notes

Related: docs/secrets.md, docs/sync/design.md.
