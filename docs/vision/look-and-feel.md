# Look and feel

## Reference

Match WebStorm's new UI with the **Darcula** theme and the **Islands** layout: tool windows and the editor drawn as rounded "islands" floating on a darker background, with small gaps between them.

## Layout

- Thin main toolbar at the top: project name, branch, run configuration picker, run/stop buttons.
- Left island: project file tree (and other tool windows on toggle).
- Center island: editor with tabs.
- Bottom island: terminal, run output, problems.
- Right island (optional): web preview.
- Narrow tool window strips on the left and right edges with icon buttons.
- Status bar at the bottom: line/column, encoding, LSP status, git branch.

## Visual rules

- Dark, low-contrast background; islands slightly lighter, rounded corners, no heavy borders.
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
