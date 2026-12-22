---
id: "0100"
type: feature
status: open
priority: p3
area: other
summary: "Chat messages disappear after a number of days, 3 by default, by deleting the keys that open them"
assignee: ""
resolution: ""
created: 2026-12-22
---

## Description

Asked for on 2026-12-22 for the encrypted chat (0094): messages last some days, 3 by default, and then nobody can read them. **Design only; do not build until the user says go.** Mock and protocol: https://claude.ai/artifact/6iD8JxJJu8HKkcDsTBZZF6

## Steps to reproduce

n/a

## Expected

- Per chat: 1, 3 (default), 7 or 30 days, or never. The chat stays; only owners change it. A shorter time applies at once, a longer one only to new messages.
- Each hour has a key derived from the hour before with HKDF (one way). Brisa keeps the oldest key still needed and deletes it as time passes, so expired messages stay sealed, also in git history and copies.
- A new random key still starts on every join or removal. It is sealed to a one-time receiving key, deleted after use; otherwise the git history could rebuild old keys.
- Each Brisa removes its expired messages from its branch. A clock set back brings nothing back.
- The keys file leaves these chats out.
- Limits, said in the app: a person can copy a message while it is there; a closed Brisa deletes keys when it next opens.

## Actual

No chat yet.

## Environment

- Brisa version / commit: 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] After the time, no key kept in the keychain, vault or memory opens the message, with a copy of the whole repository at hand (test).
- [ ] Two computers that were offline for days derive the same key.
- [ ] A computer away longer than the time gets the current key when it returns.
- [ ] Docs updated.

## Notes

Needs 0094.
