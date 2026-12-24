# Chats on another computer

The same person can use their [chats](chat.md) on several computers. Each has its own key, and messages reach all of them.

## The same number on both

1. Sign in to the same GitHub account in Brisa on the new computer and open Chat. It asks for your chats by itself.
2. Open Brisa on a computer that has them. Both show the same number, such as 931 208.
3. Compare them and click **Yes, Same Number** there. The chats arrive with the messages that it can still read.

- **No** sends nothing, and the new computer asks again only with **Ask Again**.
- A computer is confirmed once. Chats that begin later reach it without a number.
- A number that nobody confirmed is replaced after an hour.
- Where there is no system keychain, the card asks first with **Get Them Here**, since keeping the keys needs the [master password](secrets.md).
- **Start Without Them** is for when no computer has them anymore. This one is then somebody new in every chat, and the earlier chats cannot come until its own are left.

## How it works

1. Brisa looks into the private repositories with chats that the account can read, every 10 minutes, or 30 seconds with the card in sight. A chat that lists the account as a member, but is not on this computer, is wanted.
2. The new computer pushes a new public key, what it wants and the hash of a random number to `link/<id>/new`.
3. One that has the chat pushes its own random number to `link/<id>/old`. Only then the new one reveals its own.
4. Both work out the six digits from the two numbers and all keys.
5. After the confirmation, the chat's keys are sealed for that public key and pushed to `link/<id>/old`. The new computer opens them and removes both branches.

An ask signed with the person's key, as a confirmed computer has it, is answered without steps 3 and 4. Both sides check with GitHub's activity list that this very account pushed the branch. An answer from before the chat's last key change is thrown away, and a new one comes. A question that nobody answers is removed after 30 days.

## Who could misuse it

Whoever controls the GitHub account, with a stolen sign-in for example, can ask, but gets nothing unless you confirm. Standing between your two computers, they would have one chance in a million that both numbers are the same, and a computer shows 30 in a day at most. If a computer asks that is not yours, click **No** and close its access in GitHub's settings.

If one that is not yours was confirmed, or a computer is lost:

1. Close its access in GitHub's settings.
2. Have the chat's owner remove you and invite you again. That gives the chat a new key. If the chat is your own, start a new one.

There is no button to remove a single computer yet.

## With a file

**Use on Another Computer** in the card's menu has **Save Keys to a File**, a backup for when no other computer is left. **Open Keys File** is in the card of a new computer that found chats.

- The password needs 12 characters or more. The key comes from it with Argon2id, 64 MiB.
- Whoever has the file and the password can read the chats and write as you.
- Chats with disappearing messages are left out: a file would keep keys that must be deleted.

Code: `app/core/src/chat/link.rs`, `plugins/brisa/chat/src/computers.tsx`.
