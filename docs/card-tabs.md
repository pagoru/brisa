# Tabs of cards

The open tab of every card is always whole in its bar, with its close button (`app/client/tabInSight.ts`). It is checked when a card opens or becomes active, when the layout changes, and when a tab or its bar changes size.

- Dockview scrolls to a tab when it becomes active, but a new tab is still empty then, and the menu of hidden tabs takes room later. So sizes are watched too.
- After setting `scrollLeft`, a `scroll` event is sent at once. Without it, dockview puts back the place it remembers on its next frame.
- Nothing runs while a view loads: [views-speed.md](views-speed.md) shows the tabs at the end.
- A tab wider than its bar shows its start.

## Closing the last file

- In a group with other cards, one of them comes to the front. No empty Editor tab is added.
- When the file was all its group had, the group closes if another group in sight has a file or the empty Editor. Its room goes to the files beside it, else to its neighbor, and the other cards keep their size. In the last such group the empty Editor takes the file's place, so it keeps its size. Moving files to the trash does the same.
- The next file opens in the group where the last one closed, and a new terminal or Chat goes next to it. That group is remembered through view switches and restarts (`filesHome` in `.brisa/workspace.json`), until those cards leave it.

Code: `keepEditor`, `closeNow` and `editorPosition` in `app/client/project.ts`.

## An empty view

With every card closed, the next one opens alone and fills the view. The cards of the other views are still mounted in the hidden stash ([views.md](views.md)), and dockview would put a card with no position there. So cards are added with `addCard`, never `api.addPanel`, and a parked card is shown with `bring` (`app/client/project.ts`).
