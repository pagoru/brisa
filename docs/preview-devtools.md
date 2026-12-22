# Devtools in the Web Preview

The Devtools card, and Devtools in the preview window, show Chrome's own Devtools page (served by the preview browser) in a frame. The system's web view draws that page, and on Linux and macOS that is WebKit, for which Chrome does not test it. The tools are for the last used screen. Press **Devtools** again to close them. They drop the screen's theme until the pointer is over it again.

`app/core/src/devtools.js` fills in what WebKit misses. The plugin in `chrome.rs` (`devtools_plugin`) runs it in every frame of every window before the page's scripts, and it does nothing outside `http://127.0.0.1:*/devtools/`:

- **Tree scrolling.** The Elements tree has `height: 100%` in a flex item. WebKitGTK makes it as tall as all its rows, so nothing scrolls and it goes back to the top. An added style sheet pins it to its panel.
- **Styles pane.** WebKitGTK has no `requestIdleCallback`. Without it, Styles stays on its spinner.

## Testing

Brisa uses the installed Chrome, so the page changes with its version. Check a few: Chrome for Testing builds are at `storage.googleapis.com/chrome-for-testing-public/<version>/linux64/chrome-linux64.zip`. The tree must scroll, stay in place after hovering and selecting, and Styles must show rules.

Known problem: with Chrome 158 or newer Devtools is empty (issue 0096).
