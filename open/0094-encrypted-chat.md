---
id: "0094"
type: feature
status: open
priority: p3
area: other
summary: "Encrypted chat between people who use Brisa: invited by GitHub account, messages sealed and carried by GitHub branches"
assignee: ""
resolution: ""
created: 2026-12-22
---

## Description

People who use Brisa talk to each other in a card. They invited by GitHub account, messages are encrypted and go through a branch on GitHub, and Brisa polls for new ones.

**Design only for now. Do not build until the user says go.** The mock and the full protocol are on one page: https://claude.ai/artifact/6iD8JxJJu8HKkcDsTBZZF6 (tabs Mock and Protocol).

## Steps to reproduce

n/a

## Expected

Proposed protocol, waiting for approval:

- **Invitation by GitHub username, nothing else** (the user ruled out links and tokens on 2026-12-22). Brisa adds the account as a collaborator; the other Brisa finds the invitation, asks, and accepts it. The new computer pushes its public keys; the owner's Brisa checks with `GET /repos/{owner}/{repo}/activity` that the invited account pushed them, then seals the chat key for it. Removing a person removes the collaborator.
- **Repository:** private and always empty. By default Brisa creates `brisa-chat`; another can be picked only if it is private and has no files. The default branch holds only a README that says what the repository is; any other file is removed with a new commit. The text of the README is on the page above.
- **Branches:** `c/<chat>/control` (members and keys, only owners write), `c/<chat>/d-<device>` (messages, only that computer writes, so pushes never collide), `c/<chat>/j-<invitation>` (requests to join).
- **Keys:** each computer has an Ed25519 and an X25519 pair, private halves in the keychain or `vault.rs`. A new chat key on every join or removal, sealed once per member. New people read from then on only.
- **Another computer of the same person** (asked for on 2026-12-22): it makes its own device keys and branch, and gets the person's key and all chat keys, old ones too, so conversations continue. Two ways: signed in to the same GitHub account with both on, comparing 6 digits, keys sealed to the new computer; or a file with a password (`vault.rs` format), also a backup. Nobody else approves it.
- **Messages:** padded, AES-256-GCM, signed, numbered, each naming the previous one and the messages its author had seen (the order on screen).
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
- [ ] Keys pushed by an account that was not invited are refused.
- [ ] A public repository, or one with files, is refused; a file added later is removed.
- [ ] A second computer opens the earlier messages and both can write at once, added by confirming and by file.
- [ ] After a removal, that person's keys open no new message.
- [ ] Changed, replayed, missing or forged messages are shown as such, with tests.
- [ ] A cryptography review before release.
- [ ] Docs updated.

## Notes

Related: docs/secrets.md, docs/sync/design.md.
