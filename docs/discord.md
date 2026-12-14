# Discord Rich Presence

Brisa can show "Playing Brisa" in Discord: the Brisa logo, the project, the card in front and the time since Brisa opened.

```
Brisa
my-app
App.tsx
12:34 elapsed
```

- Project line: the project in front. Hidden by `discord.hideProject`.
- Card line: the card's own name. An editor card is its file name (`App.tsx`), others are `Changes`, `Log`, `Preview`, `Terminal`, and so on.
- Small corner image by card type: `code` (editors), `git` (Changes, Log, History), `preview` (Preview, Devtools), `terminal` (Terminal, Tasks). Other cards show none.
- Timer: counts from when Brisa opened.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `discord.enabled` | on | Turns the status on or off. Off clears it. |
| `discord.hideProject` | off | Leaves out the project name. |

## How it behaves

- Talks only to the Discord app on the same computer, over its local socket. Nothing else is sent anywhere.
- Updates when the card in front changes, at most once every 15 seconds (Discord's limit). The newest state wins.
- No Discord running: no error. Brisa retries after 5 seconds, then less often, up to every 5 minutes, then sleeps again once connected.
- With no Application ID set (below) it does nothing.
- Code: `app/core/src/presence.rs` (connection) and `app/client/presence.ts` (what to show).

## Create the Discord app (once)

1. Open the [Discord developer portal](https://discord.com/developers/applications) and click New Application. Name it **Brisa** (the name is what shows after "Playing").
2. Rich Presence > Art Assets: upload the logo (`assets/` logo PNG, at least 512x512) with the key `brisa`.
3. Upload four small icons, 512x512, with the keys `code`, `git`, `preview` and `terminal`.
4. General Information: copy the **Application ID**.
5. Paste it into `APP_ID` in `app/core/src/presence.rs`, then rebuild.

The ID is public (every Discord status carries it), so it is fine to commit.
