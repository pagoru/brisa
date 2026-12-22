# Chats on another computer

The same person can use their [chats](chat.md) on several computers. Each has its own key, and messages reach all of them.

## With both computers on

1. On the new one, sign in to the same GitHub account, open Chat and choose **Open My Chats from Another Computer**.
2. On the old one, choose **Use on Another Computer** in the card's menu.
3. Both show six digits. If they are the same, click **Add** on the old one.

The chats open on the new one with the messages the old one can still read.

They find each other through a repository with chats that the account can use. Each sends a new key, and the new one commits to its key before it sees the other's. The digits come from both keys, so someone in the middle would have to guess them, with one try in a million. What is sent is sealed with the keys agreed on, and the branches are deleted afterwards. A request ends after 15 minutes.

It is offered only on a computer without chats: two different identities of one person are not joined.

## With a file

**Save Keys to a File** in the card's menu, for when the computers are never on together, and as a backup. **Open Keys File** is in the dialog of step 1.

- The password needs 12 characters or more. The key comes from it with Argon2id, 64 MiB.
- Whoever has the file and the password can read the chats and write as you.
- Chats with disappearing messages are left out: a file would keep keys that must be deleted. The person has to be invited to them again, or use the way above.

## Losing a computer

There is no button to remove one computer yet. The owner can remove the person and invite them again, which gives the chat a new key.

Code: `app/core/src/chat/link.rs`, `app/client/chat/computers.tsx`.
