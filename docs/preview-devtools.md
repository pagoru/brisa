# Devtools in the Web Preview

The Devtools card, and Devtools in the preview window, show Chrome's own Devtools page in a frame. The preview browser serves it and `app/core/src/devtools.rs` passes it on. The system's web view draws that page, and on Linux and macOS that is WebKit, for which Chrome does not test it. The tools are for the last used screen. Press **Devtools** again to close them. They drop the screen's theme until the pointer is over it again.

`devtools.rs` answers on its own port of `127.0.0.1`, only the page's files and its socket, and only to the tools themselves. It changes two things:

- **Headers.** From version 159 Chrome says that no other page may show the tools (`frame-ancestors 'none'`, `X-Frame-Options`). Only the type and the length are passed on.
- **An `await` outside a function**, in `core/platform/platform.js`. WebKitGTK 2.52.1 hands out a module like that before it has run when two places load it at once, which left the tools of version 158 empty (2.52.6 does not). If Chrome writes that module another way, it is passed on as it is.

`app/core/src/devtools.js` fills in what WebKit misses. The plugin in `chrome.rs` (`devtools_plugin`) runs it in every frame of every window before the page's scripts, and it does nothing outside `http://127.0.0.1:*/devtools/`:

- **Tree scrolling.** The Elements tree has `height: 100%` in a flex item. WebKitGTK makes it as tall as all its rows, so nothing scrolls and it goes back to the top. An added style sheet pins it to its panel.
- **Styles pane.** WebKitGTK has no `requestIdleCallback`. Without it, Styles stays on its spinner.

## Testing

Brisa uses the installed Chrome, so the page changes with its version. Check a few: Chrome for Testing builds are at `storage.googleapis.com/chrome-for-testing-public/<version>/linux64/chrome-linux64.zip`. The tree must scroll, stay in place after hovering and selecting, and Styles must show rules.

Checked in a frame with versions 157, 158 and 159, on WebKitGTK 2.52.1 and 2.54.6.
