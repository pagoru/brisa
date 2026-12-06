# Look and feel

## Reference

Match WebStorm's new UI with the **Darcula** theme and the **Islands** layout: tool windows and the editor drawn as rounded "islands" floating on a darker background, with small gaps between them.

## Layout: free cards

More flexible than WebStorm: no fixed side or bottom docks. See [cards.md](cards.md).

- Custom title bar at the top: project, branch, file path, task picker, run. See [../window.md](../window.md).
- Everything else (file tree, editors, terminals, run output, preview, git, docs, test status) is a **card**: a rounded island the user creates, moves, resizes and groups. Cards always fill the window and the layout is restored when the project reopens.
- No status bar: cards reach the bottom. File details live in the title bar.

## Visual rules

- Dark, low-contrast background; islands slightly lighter, rounded corners, no heavy borders.
- A slow glow in the project's own color behind everything that is not code.
- One accent color (blue) for focus and selection.
- Editor font: **Monaco** (decided). Monaco ships with macOS only and cannot be bundled, so on Linux and Windows the IDE falls back to a close open font (Menlo-style: DejaVu Sans Mono or JetBrains Mono) unless the user installs Monaco.
- UI font: system font (Inter as fallback).
- Icons: simple line icons in the same style as the new JetBrains UI, drawn by the project or taken from an openly licensed set. JetBrains assets are not copied.

## Theming

- Only Darcula Islands for now (D8). No light theme or theme import yet.
- Colors still live in one token file (UI tokens + syntax tokens as CSS variables), so more themes are cheap to add later.

## Keyboard

- Default keymap close to WebStorm's (Double Shift search, Ctrl/Cmd+Shift+F, Shift+F10 run, etc).
- Keymap is a user-editable file.
