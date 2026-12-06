# Card layout

Decided (D12): panels are free cards, not WebStorm's fixed side and bottom tool windows.

## Behavior

- A **card** is any panel: file tree, editor group, terminal, run output, preview, git, docs, tests, search results.
- **Create** a card from the command palette, a toolbar "+" button, or a shortcut (for example `Cmd+N` then pick a type).
- **Move** by dragging its header. Cards snap to a grid and to each other's edges, keeping the Islands gaps.
- **Resize** from any edge; neighbors adjust.
- **Group**: drop a card on another to stack them as tabs inside one card.
- **Split**: drag a tab out of a card to make a new card.
- **Maximize** one card temporarily (like WebStorm's `Ctrl+Shift+F12`), then restore.
- **Float**: pop a card into its own OS window (useful for the preview on a second screen).
- **Layouts**: save named arrangements per project (for example "coding", "review", "preview"), switch with a shortcut.

## Defaults

A new project opens with a sensible layout: file tree card on the left, editor card in the center, terminal card at the bottom. The user can rearrange from there.

## Implementation notes

- Layout is a tree of splits plus a list of floating cards, stored as JSON per project (outside git by default).
- In React, cards are components keyed by id; the layout engine owns position and size only.
- Existing libraries to evaluate before writing our own: `dockview`, `flexlayout-react`, `react-mosaic`.
