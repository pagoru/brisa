# Tabs of cards

The open tab of every card is always whole in its bar, with its close button (`app/client/tabInSight.ts`). It is checked when a card opens or becomes active, when the layout changes, and when a tab or its bar changes size.

- Dockview scrolls to a tab when it becomes active, but a new tab is still empty then, and the menu of hidden tabs takes room later. So sizes are watched too.
- After setting `scrollLeft`, a `scroll` event is sent at once. Without it, dockview puts back the place it remembers on its next frame.
- Nothing runs while a view loads: [views-speed.md](views-speed.md) shows the tabs at the end.
- A tab wider than its bar shows its start.
