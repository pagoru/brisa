# Preview in its own window

Setting: Settings > Preview > **Open Preview in its own window** (`preview.ownWindow`, off by default).

## Why

The Web Preview card draws Chrome's frames on a canvas in the main window. With heavy pages (React apps) that work competes with the editor's thread. A Brisa window is a process of its own with its own web view, so a preview window never takes time from the editor.

## What happens

With the setting on, the rail's Web Preview button and every local address you click (terminal output, editor links, Markdown) start a new Brisa window on the project showing only the Preview. Each open starts a new window; close it when done.

- Started as `brisa <folder> --new-window --preview[=<url>]` (`update::open_preview_window`). The window reads the flag with `preview_window_mode`.
- Code: `app/client/PreviewWindow.tsx` hosts the same `PreviewCard` with a stub project.
- Address, screens and themes are saved per project in the window's storage and restored.
- The window does not save its size over the main window's (`window_state::track`).
- Syncing and project loading are skipped in it.

## Limits

- No Devtools button, and clicking a stack frame does not open the file in the main window.
- HTML files of the project (Open in Preview) still use the card.
- Chrome itself is shared: it already runs once for all windows.
