# Rail

A column of buttons at the right of the cards. Each opens a card, or brings it forward if it is open. The open one has a blue mark. Hover shows its name and key.

Default order: Project, Tasks, Changes, Log, Terminal, Web Preview, Problems, Statistics, HTTP Responses, then a divider and Settings and Brisa Settings. The **Background Tasks** button always sits at the bottom, below its own divider, and is not part of the order ([background-tasks.md](background-tasks.md)). Terminal shows an open terminal before it starts another (⌥F12 starts one). The Editor, History and Devtools cards open from files and links.

## Settings buttons

- **Settings** (⌘,) opens the [Settings card](settings.md). `settings.json` opens from the card's own link.
- **Brisa Settings** opens the same card on its Project page, which edits the project's `brisa.json` ([project-settings.md](project-settings.md)).

A red dot on Settings means a settings file has a problem or sync needs attention. A red dot on Brisa Settings means `brisa.json` has a problem. The old title bar settings menu is gone; its Reset Card Layout moved to the [views](views.md).

## Arrange

- Drag a button to move it. A blue line shows where it lands.
- Right-click a button, space or divider: Add Space Above/Below, Add Divider Above/Below, Remove Space/Divider, Reset Order.
- A space is a gap. A divider is a thin line across the rail.

## Where it is kept

The `rail.order` setting in `settings.json`, so [settings sync](sync/design.md) carries it. It is a list of card names with `|` for a space and `-` for a divider, for example `files tasks | changes log - terminal`. The button names are the card names, plus `brisa` for Brisa Settings. The Settings card does not list it. A card the list lacks comes at the end. An old `git` entry reads as `changes log`.

## Selected card

The card that has focus has a soft gray border all around it (`.dv-active-group` in `app.css`).

## Add a card to the rail

Add one entry to `railEntries` in `app/client/railEntries.tsx`: component name, label, optional key hint, icon and an `open` function. The button, its open mark, tooltip and place in the order follow from it. A card the saved order lacks comes at the end.

Code: `app/client/Rail.tsx`, `railEntries.tsx` (the registry), `railOrder.ts` (with tests).
