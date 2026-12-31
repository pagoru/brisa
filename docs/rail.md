# Rail

A row of buttons beside the cards: at the right, or at the left or the bottom (`rail.side`, or right-click the rail). Each opens a card, or brings it forward if it is open. The open one has a blue mark. Hover shows its name and key.

Default order: Project, Tasks, Changes, Log, [Issues](issues-card.md), Terminal, Web Preview, Problems, Statistics, [System Usage](system-usage.md), [HTTP Requests](http-requests.md), Docker, Database, [TODO](todo.md) and, while it is [turned on](ai-completion.md), AI Completion. At the bottom is [Chat](chat.md), while it is on, and below a line the **Background Tasks** button ([background-tasks.md](background-tasks.md)). Terminal shows an open terminal before it starts another (⌥F12 starts one). The Editor, History, Devtools and HTTP response cards open from files and links.

Settings is not on the rail: it is the gear at the top right of the header ([settings.md](settings.md)).

Empty space in the rail, with its spaces and lines, drags the window, and a double-click toggles maximize, like the header.

**Icon size** (`rail.iconSize`, 12 to 32 pixels, 15 by default) makes the icons bigger, and the buttons and the rail with them. When there are more than fit, they get smaller, so all stay in reach.

## Arrange

Settings > **Rail** (or right-click the rail > Rail Settings…) lists what the rail holds, in its order:

- The rail is a [plugin](plugins/turning-off.md) (`rail.enabled`). Off hides all of it, and a button in the header lists the panels. Background tasks then show as toasts.
- Each icon has a switch. Right-click an icon > **Turn Off** turns the whole panel off instead, and the row then has **Turn it on**. A hidden one keeps its place, and its card still opens with its keys or from Search actions. Right-click an icon > Hide does the same. The switch of Background Tasks is `appearance.backgroundTasks`.
- Drag a row to move it, or focus its handle and press the up and down keys. A blue line shows where it lands. Esc drops the drag.
- **Space** is a gap, **Line** a thin line, and **Flexible space** takes the room that is left, so what follows goes to the bottom. Drag one into the list, or click to add it at the top. Its × removes it.
- **Show all** brings hidden icons back. **Reset order** goes back to the default order.

The rail draws no space or line that has nothing shown below it.

## Where it is kept

In `settings.json`, so [settings sync](sync/design.md) carries it. Card names are those of `railEntries`.

- `rail.order`: the names, with `|` for a space, `-` for a line, `~` for a flexible space and `background` for Background Tasks, for example `files tasks | changes log ~ - background`. A card the list lacks comes above its last flexible space, or at the end; Chat comes right above Background Tasks. A list without `background`, as older versions wrote, gets `~ - background` at the end. An old `git` entry reads as `changes log`; other unknown names are ignored.
- `rail.hidden`: the names of the hidden icons.

## Selected card

The card that has focus has a soft gray border all around it (`.dv-active-group` in `app.css`).

## Add a card to the rail

Add one entry to `railEntries` in `app/client/railEntries.tsx`: component name, label, a line about it, optional key hint, icon and an `open` function. `hover` shows more than the name. The button, its open mark, tooltip, place in the order and row in Settings follow from it. Its [plugin](plugins/turning-off.md#in-the-code) names it as `rail`, and decides if it shows. Add it to Search actions too (`find/actions.ts`), or it cannot be opened while hidden.

Code: `app/client/Rail.tsx`, `settings/RailPage.tsx`, `railEntries.tsx` (the registry), `railOrder.ts` (with tests).
