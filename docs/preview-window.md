# Preview in its own window

Setting: Settings > Preview > **Open Preview in its own window** (`preview.ownWindow`, off by default).

## Why

The Web Preview card draws Chrome's frames on a canvas in the main window. With heavy pages (React apps) that work competes with the editor's thread. A preview window is a process of its own with its own web view, so it never takes time from the editor.

## Use

The rail's Web Preview button and every local address you click (terminal output, editor links, Markdown) show the project's preview window. Each project has one: when it is open it comes to the front, on the address clicked.

The header is the main window's: same height, glow and window buttons (macOS keeps its traffic lights), and empty space drags it.

- **Servers**: the addresses the project's terminals run, as in the card. Pick one to open it. Opening the list, or **Refresh ports**, reads it again and leaves out servers that no longer answer. It follows the same settings as the card, see [preview-ports.md](preview-ports.md).
- **Reload** loads the page again. A page also follows its server's restarts, see [preview.md](preview.md#restarts).
- **Devtools** shows or hides Chrome's tools in a card below the page. Drag the gap to resize it.

Address, screens and themes are kept per project. The window opens at the main window's saved spot, moved a little, and does not save its own.

## How

`brisa <folder> --new-window --preview[=<url>]` is a preview window. `app/core/src/preview_window.rs` lets the windows talk through files in `preview/<hash of the project>/`, next to the settings:

| File | What it is |
| --- | --- |
| `window.lock` | Locked while the window is open. A second one hands its address over and ends |
| `ask.json` | The last request: come to the front, on an address if given |
| `servers-<pid>.json` | The servers of one Brisa window's terminals, written while the setting is on (`app/client/preview/share.ts`) |

The preview window looks at them every 300 ms. `app/client/PreviewWindow.tsx` hosts the same `PreviewCard`, with a small stand-in for the dock.

## Limits

- Clicking a stack frame does not open the file in the main window.
- HTML files of the project (Open in Preview) still use the card.
- Closing the main window stops its terminals, so the list empties. The preview window stays open.
- On Wayland the system may refuse to bring the window to the front.
- Chrome itself is shared by all windows.
