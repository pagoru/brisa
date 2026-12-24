# Chat

Encrypted chat between people who use Brisa. Open it with the balloon on the [rail](rail.md), above the line of Background Tasks, or **Show Chat** in Search actions. A blue dot on it means something new.

There is no server of Brisa's. Messages go through a private GitHub repository, sealed so that GitHub cannot read them: [chat-protocol.md](chat-protocol.md).

## Start

- Sign in to [GitHub](github-account.md). People are GitHub accounts: there are no links or tokens to join.
- **New Chat** uses the repository `brisa-chat` of your account, which Brisa creates, or a private and empty one that you pick. It never has more than a README that says what it is.
- **Invite** takes a GitHub username and gives that account access to the repository. The person sees the invitation in their Chat card and clicks Join, also when they accepted it on GitHub's page before. The owner's Brisa lets them in, so it has to be open.
- Only the chat's owner invites, removes people and changes the days.

## Write

- Enter sends, Shift+Enter starts a line. **Add Selection** adds the lines selected in the editor, with their colors. A click on their path opens the file, if this project has it.
- Below the text box is what GitHub's [limit](#limits) still allows, and when the message will disappear.
- Without a connection, messages wait and go out later.

## Disappearing messages

They disappear 3 days after they are sent. The owner can choose 1, 3, 7 or 30 days, or never. Then every Brisa in the chat deletes the key that opens them, so the copy on GitHub cannot be read either. Someone can still copy a message while it is there, and a changed Brisa could keep the keys.

## Profile and who is online

**Your Profile** in the card's menu has the name, a picture or color, this computer's name, and whether others see that you have Brisa open. It is sealed too. The gray `@account` is the GitHub account that proved to be that person's.

The green dot is renewed every 5 minutes, and removed when the last window closes. While messages use the whole limit it can come late.

## Limits

GitHub [recommends](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits) at most 6 pushes a minute and 15 reads a second for a repository, for everyone in it together. Brisa keeps to it:

- The text box shows the 6 sends. Each used one comes back after a minute, and its bar fills meanwhile.
- After 3 of them, messages written close together go out in one send, every 10 seconds.
- At the limit, messages wait in the card and say for how long.

Brisa checks for messages every 5 seconds while people write, 15 with the card in sight, and 60 otherwise. After errors it waits longer, up to 5 minutes.

## Another computer

Sign in to the same GitHub account there and open Chat: both computers show a number, and the chats arrive once you confirm it. See [chat-computers.md](chat-computers.md).

## Off

Settings > Plugins > Chat (`chat.enabled`) removes all of it: the rail button, the card, the checks and the online mark. Chats stay, and are there when it is on again.

## When someone breaks the repository

Every Brisa in the chat has a copy. If branches are deleted or messages removed, the first one to notice puts them back and says which account did it. Files added to the main branch are removed. If the repository itself is deleted, the chat stays readable where it is but does not move to another one.

## Not there yet

Several owners, editing or deleting a message, files, and notifications outside Brisa.

## Code

`plugins/brisa/chat/src/`: `ChatCard.tsx`, `Conversation.tsx`, `dialogs.tsx`, `computers.tsx`, and `format.ts` with tests. `app/client/chat/store.ts` keeps the messages. The core is in [chat-protocol.md](chat-protocol.md). More computers: [chat-computers.md](chat-computers.md).
