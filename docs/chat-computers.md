# Chats on another computer

The same person can use their [chats](chat.md) on several computers. Each has its own key, and messages reach all of them.

## By itself

Sign in to the same GitHub account in Brisa on the new computer. Its chats arrive with the messages that the other one can still read, and so do those that begin later. Nobody has to confirm.

- A computer that has the chats must be open at some moment, not at the same time as the new one.
- Where there is no system keychain, the card asks first with **Get Them Here**, since keeping the keys needs the [master password](secrets.md).
- The computer that gave them says "**laptop** now has your chats too".
- **Start Without Them** is for when no computer has them anymore. This one is then somebody new in every chat, and the earlier chats cannot come until its own are left.

## How it works

1. Brisa looks into the private repositories with chats that the account can read, every 10 minutes, or 30 seconds with the card in sight. A chat that lists the account as a member, but is not on this computer, is wanted.
2. The computer pushes a new public key and what it wants to `link/<id>/new`.
3. Another computer that has the chat seals its keys for that public key and pushes them to `link/<id>/old`.
4. The new one opens them, removes both branches and writes to the chat with a key of its own.

Both sides check with GitHub's activity list that this very account pushed the branch, so other people in the repository can neither ask nor answer. An answer from before the chat's last key change is thrown away, and a new one comes. A question that nobody answers is removed after 30 days.

## Who could misuse it

Whoever controls the GitHub account, with a stolen sign-in for example, can get the chats this way, with the messages that did not disappear yet. That is the price of not confirming. If a computer shows up that is not yours:

1. Close its access in GitHub's settings.
2. Have the chat's owner remove you and invite you again. That gives the chat a new key. If the chat is your own, start a new one.

There is no button to remove a single computer yet. The same two steps are for a lost one.

## With a file

**Use on Another Computer** in the card's menu has **Save Keys to a File**, a backup for when no other computer is left. **Open Keys File** is in the card of a new computer that found chats.

- The password needs 12 characters or more. The key comes from it with Argon2id, 64 MiB.
- Whoever has the file and the password can read the chats and write as you.
- Chats with disappearing messages are left out: a file would keep keys that must be deleted.

Code: `app/core/src/chat/link.rs`, `app/client/chat/computers.tsx`.
