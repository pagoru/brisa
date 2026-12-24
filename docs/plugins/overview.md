# How plugins work

A plugin is a folder with a `plugin.json` and code in TypeScript, Rust or both.

| | TypeScript | Rust |
| --- | --- | --- |
| Runs | In the window, as a module | Beside it, as WebAssembly |
| Draws | Any React component | A tree of components that Brisa draws |
| Best for | Panels, the editor, changing what is there | Heavy work, big files, drivers |
| Reaches | The whole window | Only what the API gives |
| When it hangs or fails | Can slow the window down. An error while drawing shows inside its card | Only the plugin stops |
| Built | Once for every system | Once for every system |

Both have the same API with the same names. The panels of Brisa do not use it yet: see [moving.md](moving.md).

## Why like this

- **TypeScript in the window.** Changing everything means being where everything is: React, the cards and CodeMirror are the same ones that Brisa uses.
- **Rust as WebAssembly.** Rust has no stable binary interface, so a native library would work only with the exact compiler that built Brisa. A WebAssembly module works on every system and every version, and cannot crash the app. Zed does it the same way.

## The life of a plugin

1. Brisa reads `plugin.json` only. Panels, commands and settings named there show without running any code.
2. The code starts when it is needed: its panel opens, its command runs, a file of its language opens. With `"start": "always"` it starts right after the window is drawn.
3. `start` runs once for each open project and gets its own `brisa`.
4. Everything it adds is remembered. When the plugin is turned off, updated or removed, or the project closes, Brisa takes it all back. No restart.
5. An error in `start` turns off that plugin, and Settings > Plugins says why. The rest goes on.

`brisa --no-plugins` opens Brisa without the ones that you wrote or installed, for when one breaks the window.

## Parts of the window

What is not a plugin is the core: the window with its cards, the project switcher, commands and keys, and Settings, where Plugins is a page. Everything else can be turned off, the Project panel, the Editor, the Terminal, Git and the rail included: see [catalog.md](catalog.md).
