# Card layout

Decided (D12): panels are cards, not WebStorm's fixed side and bottom tool windows.

## Behavior

- A **card** is any panel: file tree, editor group, terminal, run output, preview, git, docs, tests, search results.
- Cards always **fill the whole window** below the title bar: no floating cards and no pop-out windows.
- **Create** a card from the command palette, a toolbar "+" button, or a shortcut.
- **Move** by dragging its header to another place in the grid; the other cards reflow to keep the window full.
- **Resize** by dragging the gap between cards; neighbors adjust.
- **Group**: drop a card on another to stack them as tabs inside one card.
- **Split**: drag a tab out of a card to make a new card.
- **Maximize** one card temporarily to full window (button or Cmd+Shift+F12), then restore. Minimizing a maximized card, or maximizing a minimized one, restores it first.
- **Minimize** a card to its tab bar (button or Cmd+Shift+M). Neighbors take the space; saved with the layout and views. A card alone in its column keeps its column but shows only the tab bar. Dragging its top edge up opens it too, at the height where the drag ends; left nearly closed, it stays minimized. A tab opened or dropped in a minimized card opens the card. Restore minimized cards in reverse order to get the exact sizes back.

## Persistence

- The layout, the open cards and their state (open files, cursor positions, terminals, preview URL, scroll) are saved per project.
- Reopening the project restores everything as it was.
- Stored in a per-project state file kept by the IDE (for example `.brisa/workspace.json`, git-ignored), not in `brisa.json`.

## Defaults

A new project opens with file tree on the left, editor in the center, terminal at the bottom.

## Implementation notes

- Layout is a tree of splits (no floating list), stored as JSON.
- In React, cards are components keyed by id; the layout engine owns position and size only.
- Library: `dockview-react`, with floating groups disabled. Each open file and terminal is one card tab.
