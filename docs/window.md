# Window

## Title bar

It replaces the system title bar. Empty space drags the window, and double-clicking it zooms.

| Part | What it does |
| --- | --- |
| Logo | The Brisa mark, left of the project, see [logo.md](logo.md). It drags the window like empty space |
| Project | Badge and name. Lists recent projects and Open Folder. Marks [running jobs](#running-jobs) |
| Branch | Local and remote branches, filtered by typing. Picking one does a [Checkout](git.md); ⋯ beside one, or a refusal, offers to stash or discard changes. Also opens the [Changes and Log cards](git.md) |
| Views | Saved card layouts and the reset-layout button (asks first), see [views.md](views.md). The settings gear is at the right end, see [settings.md](settings.md) |
| File path | Icon, name and full path of the editor in front, with types (deno, web or universal). Errors show here; click to dismiss |
| Zoom | Shows when the editor text is zoomed; click to reset |
| Task and run | Picks a `package.json` script or `deno.json` task, remembered per project, and runs it in a new terminal |
| + | Adds a Project, Tasks, Git, Terminal or [Web Preview](preview.md) card |
| Search | [Search everywhere](search.md): files, actions and text |

macOS keeps its own close, minimize and zoom buttons over the header. Linux and Windows draw theirs at the right (untested).

There is no status bar: cards reach the bottom of the window.

Window corners: see [window-corners.md](window-corners.md).

## Window spot

The window reopens where you left it, see [window-state.md](window-state.md).

## Running jobs

A spinner beside the project name means a terminal of this project is running something (a task, a server, tests or any command). That terminal's tab has the same spinner, with the command as its tooltip. A dot means another open project is. The tooltip lists the commands. In the menu, each busy open project has its own spinner and tooltip.

Terminals are checked once a second. Jobs sent to the background with `&` are not seen, and Windows shows nothing.

## Closing terminals

Closing a terminal, a project or the window stops what its terminals are running, and kills what ignores that for a second. Jobs sent to the background are left alone. On Windows only the shell is ended.

When a project reopens, plain terminals start as new shells. Terminals of tasks are not restored.

## Terminal menu

Right-click a terminal for Copy (needs selected text), Paste, Select All and Clear. Copy takes plain text. Paste is bracketed when the program asks for it, so a shell waits for Enter. In a program that uses the mouse, the right button goes to it: hold Shift for the menu. On Linux this is untested.

## Editor zoom

⌘ + scroll or a trackpad pinch over an editor, or ⌘+ and ⌘-, change the editor text size (8 to 32 px). Zoom steps from the `editor.fontSize` [setting](settings.md), 13 by default, and ⌘0 returns to it. It is remembered for all projects. The rest of the window does not zoom.

## Project glow

Project menu cards use the same colors: see [project cards](project-cards.md).

A hash of the project's folder name picks one color, which also fills the project badge. The glow uses it and up to three nearby tones: a little warmer or cooler, lighter or softer. Soft blobs of these colors drift behind the header, the gaps and cards without code. Editors, terminals and images stay solid. A veil of the window color over all of it, and brighter header text, keep the header readable on any hue.

The [Settings card](settings.md), under Appearance > Glow, turns it off and sets its intensity, speed, number of tones and hue spread (narrow by default, medium or wide). It pauses while another app is in front, and stays still when the system asks for reduced motion.

To stay cheap, the blobs are plain gradients that only move (no blur filter, no repaint), at 20 steps a second or fewer.

## Corners

Cards, tabs, buttons, menus and rows share one radius, `--radius` in `app/client/tokens.css`.

## Glow in a big window

The glow blobs only move (`translate`, no `scale`, own layer with `will-change`), so a step does not draw the gradients again. Above about 1920 x 1200 CSS pixels (full screen) the colors hold still (`.glow-large`), since moving blobs that size made the whole window slow (issue 0067). Settings > Glow > Motion: Off does the same at any size.
