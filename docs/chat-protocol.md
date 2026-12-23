# Chat protocol

How the [chat](chat.md) works below the card. **It has not been reviewed by a cryptographer.** Do not trust it yet with what must never leak.

## Keys

All from aws-lc: Ed25519 signs, X25519 agrees on keys, HKDF-SHA256 derives them, AES-256-GCM seals.

- A **person** has a signing key, and each of their **computers** has its own, certified by the person's.
- The chat's id is the hash of the founder's key, so nobody can present another founder.
- An **epoch** is a random key of the chat. A new one starts when someone joins, leaves or is removed, or the days change. It is sealed for each computer with a one-time key of that computer, which is deleted after 12 hours at most.
- Each hour has a key derived from the one before, one way. When a message is older than the chat's days, its hour's key is deleted, and the older ones cannot be computed again.
- Names, pictures and online marks use a second key of the epoch, which lasts.

New people cannot read what was written before. Those removed cannot read what comes after.

## Branches

| Branch | What | Who writes |
| --- | --- | --- |
| `main` | The README | Brisa |
| `c/<chat>/control` | Numbered, signed list of who is in, the days, and the epoch keys | The owner |
| `c/<chat>/d-<computer>` | Its certificate, one-time keys and messages | That computer |
| `c/<chat>/p-<computer>` | The online mark, overwritten | That computer |
| `c/<chat>/j-<computer>` | A request to come in | An invited account |
| `link/<id>/new`, `old` | [Another computer](chat-computers.md) asks, and one with the chats answers | Computers of one account |

Each message is signed, numbered, and says the hash of the one before, so a missing, repeated or moved one is noticed. Sizes are padded. Files of messages that disappeared are removed from the branches, with their commits.

## Joining

The owner invites an account. The invited Brisa pushes its keys to a `j-` branch. GitHub's activity list says which account made that push, so the owner's Brisa only lets in the invited one, without tokens.

Invitations come from GitHub's list, and from the control branches of the private repositories that the account can already read, for one that was accepted on GitHub's page.

## What is trusted to GitHub

Who has an account. It cannot read messages by itself, but whoever controls an account, GitHub included, could join as it where it is invited. It cannot [add a computer](chat-computers.md#who-could-misuse-it) by itself: that needs a number confirmed on one that has the chats.

## Damage

A branch may only grow, or lose what expired. Anything else is refused: the local copy stays and is pushed again with `--force-with-lease`. The activity list says who did it.

## What GitHub sees

Which accounts share the repository, when each one writes, and roughly how much. Not the messages, the chat's name, or names and pictures.

## On this computer

`<app data>/chat/` has a bare git copy of each repository and `state`, an encrypted file. Its key is in the system keychain or [Brisa's encrypted file](secrets.md), and is renewed whenever keys expire, so an old copy of `state` does not bring them back. Backups of the whole computer that include the keychain can.

Windows of Brisa share the work through file locks. Git gets no hooks and never asks for a password.

## Code

`app/core/src/chat/`: `crypto.rs`, `wire.rs` (the formats), `repo.rs` (git), `hub.rs` (GitHub, through `gh`), `state.rs`, `cache.rs` (what was opened), `engine.rs` (the rules), `link.rs`, `view.rs` (what the card gets), `mod.rs` (the thread and the commands). `tests.rs` runs several people against one repository, with a stand-in for GitHub: `cargo test chat::`.
