# Window

## Title bar

It replaces the system title bar. Empty space drags the window, and double-clicking it zooms.

| Part | What it does |
| --- | --- |
| Logo | The Brisa mark, left of the project, see [logo.md](logo.md). It drags the window like empty space |
| Project | Badge and name. Lists recent projects and Open Folder |
| Branch | Local and remote branches, filtered by typing. Picking one does a [Checkout](git.md); ⋯ beside one, or a refusal, offers to stash or discard changes. Also opens the [Git card](git.md) |
| Views | Saved card layouts, see [views.md](views.md) |
| File path | Icon, name and full path of the editor in front, with cursor position and types (deno, web or universal). Errors show here; click to dismiss |
| Zoom | Shows when the editor text is zoomed; click to reset |
| Task and run | Picks a `package.json` script or `deno.json` task, remembered per project, and runs it in a new terminal |
| + | Adds a Project, Tasks, Git, Terminal or [Web Preview](preview.md) card |
| Search | Go to file. It matches file names and paths, not file contents |
| Settings | Opens the [Settings card](settings.md) or `settings.json`, edits `brisa.json`, resets the card layout. A red dot means a settings file has a problem |

macOS keeps its own close, minimize and zoom buttons over the header. Linux and Windows draw theirs at the right (untested).

There is no status bar: cards reach the bottom of the window.

## Editor zoom

⌘ + scroll or a trackpad pinch over an editor, or ⌘+ and ⌘-, change the editor text size (8 to 32 px). Zoom steps from the `editor.fontSize` [setting](settings.md), 13 by default, and ⌘0 returns to it. It is remembered for all projects. The rest of the window does not zoom.

## Project glow

A hash of the project's folder name picks one color, which also fills the project badge. The glow uses it and up to three nearby tones: a little warmer or cooler, lighter or softer. Soft blobs of these colors drift behind the header, the gaps and cards without code. Editors, terminals and images stay solid. A veil of the window color over all of it, and brighter header text, keep the header readable on any hue.

The [Settings card](settings.md), under Appearance > Glow, turns it off and sets its intensity, speed, number of tones and hue spread (narrow by default, medium or wide). It pauses while another app is in front, and stays still when the system asks for reduced motion.

To stay cheap, the blobs are plain gradients that only move (no blur filter, no repaint), at 20 steps a second or fewer.

## Corners

Cards, tabs, buttons, menus and rows share one radius, `--radius` in `app/client/tokens.css`.
