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
- Editor font: JetBrains Mono by default (open license), configurable.
- UI font: system font (Inter as fallback).
- Icons: simple line icons in the same style as the new JetBrains UI, drawn by the project or taken from an openly licensed set. JetBrains assets are not copied.

## Theming

- A theme is one file (TOML or JSON) with named color tokens: UI tokens (background, island, border, accent, text) and syntax tokens (keyword, string, comment, etc).
- Darcula Islands is the default built-in theme.
- Themes reload live when the file changes.
- Possible later: import VS Code color themes, since they are plentiful.

## Keyboard

- Default keymap close to WebStorm's (Double Shift search, Ctrl/Cmd+Shift+F, Shift+F10 run, etc).
- Keymap is a user-editable file.
