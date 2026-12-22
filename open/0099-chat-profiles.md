---
id: "0099"
type: feature
status: open
priority: p3
area: other
summary: "Chat profiles: name and picture, who is online, and the person's confirmed GitHub account"
assignee: ""
resolution: ""
created: 2026-12-22
---

## Description

Asked for on 2026-12-22 for the encrypted chat (0094): set up your profile, see who is online, and see whether a person uses their own GitHub account, with its name like `@pagoru`. **Design only; do not build until the user says go.** Mock and protocol: https://claude.ai/artifact/6iD8JxJJu8HKkcDsTBZZF6

## Steps to reproduce

n/a

## Expected

- **Profile** (card's `⋯` menu, or Edit in People): name, a color or a picture (cut to a small square), this computer's name, GitHub account, and whether to show when you are online. One profile for all chats and computers, sent sealed and signed. A name change leaves a note in the chat; no two people in a chat share a name.
- **GitHub name:** shown next to the name only when the person has access with their own account. The owner's Brisa confirms it with `GET /repos/{owner}/{repo}/activity`, which names who pushed a branch, and signs it. People who came in with a deploy key show "through a link" and no tag. They can connect an account later, which replaces the key.
- **Online:** a green dot, or "Last here at 10:21". A sealed "I am here" on opening, every 5 minutes and on closing, force-pushed to `c/<chat>/p-<device>` so history does not grow; one push for all chats of a repository, less often with more than ten people. The dot can stay up to 7 minutes after a crash. Can be turned off.

## Actual

No chat yet.

## Environment

- Brisa version / commit: 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A changed name, color or picture reaches the other people and your other computers.
- [ ] A typed or false GitHub name is never shown as a tag; a person with a deploy key never shows the owner's.
- [ ] The dot goes off after closing Brisa, and within 7 minutes after a crash.
- [ ] With online turned off, nothing is pushed for it.
- [ ] Docs updated.

## Notes

Needs 0094.
