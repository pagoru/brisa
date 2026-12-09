# Rail

A column of buttons at the right of the cards. Each opens a card, or brings it forward if it is open. The open one has a blue mark. Hover shows its name and key.

Default order: Project, Tasks, Git, Terminal, Web Preview, Problems, Statistics, HTTP Responses. Terminal shows an open terminal before it starts another (⌥F12 starts one). Settings stays in the title bar. The Editor, History and Devtools cards open from files and links.

## Arrange

- Drag a button to move it. A blue line shows where it lands.
- Right-click a button or a space: Add Space Above/Below, Remove Space, Reset Order.

## Where it is kept

The `rail.order` setting in `settings.json`, so [settings sync](sync/design.md) carries it. It is a list of card names with `|` for a space, for example `files tasks | git`. The Settings card does not list it. A card the list lacks comes at the end.

Code: `app/client/Rail.tsx`, `railOrder.ts` (with tests).
