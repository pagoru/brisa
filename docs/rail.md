# Rail

A column of buttons at the right of the cards. Each opens a card, or brings it forward if it is open. The open one has a blue mark. Hover shows its name and key.

Default order: Project, Tasks, Changes, Log, [Issues](issues-card.md), Terminal, Web Preview, Problems, Statistics, [HTTP Requests](http-requests.md), Docker, Database, [TODO](todo.md) and, while it is [turned on](ai-completion.md), AI Completion. The **Background Tasks** button always sits at the bottom, below its own divider, and is not part of the order ([background-tasks.md](background-tasks.md)). Neither is [Chat](chat.md), right above that divider while it is on. Terminal shows an open terminal before it starts another (⌥F12 starts one). The Editor, History, Devtools and HTTP response cards open from files and links.

Settings is not on the rail: it is the gear at the top right of the header ([settings.md](settings.md)).

Empty space in the rail drags the window and a double-click toggles maximize, like the header. Buttons, spaces and dividers keep their own click and drag.

## Arrange

- Drag a button to move it. A blue line shows where it lands.
- Right-click a button, space or divider: Add Space Above/Below, Add Divider Above/Below, Remove Space/Divider, Reset Order.
- A space is a gap. A divider is a thin line across the rail.

## Where it is kept

The `rail.order` setting in `settings.json`, so [settings sync](sync/design.md) carries it. It is a list of card names with `|` for a space and `-` for a divider, for example `files tasks | changes log - terminal`. The button names are the card names. The Settings dialog does not list it. A card the list lacks comes at the end. An old `git` entry reads as `changes log`; old `settings` and `brisa` entries are ignored.

## Selected card

The card that has focus has a soft gray border all around it (`.dv-active-group` in `app.css`).

## Add a card to the rail

Add one entry to `railEntries` in `app/client/railEntries.tsx`: component name, label, optional key hint, icon and an `open` function. The button, its open mark, tooltip and place in the order follow from it. A card the saved order lacks comes at the end.

Code: `app/client/Rail.tsx`, `railEntries.tsx` (the registry), `railOrder.ts` (with tests).
