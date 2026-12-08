# Web Preview card

Shows a running web project inside Brisa. Add it with the **+** button.

## Design

The page is an `<iframe>` inside the card, not a second native web view.

| | iframe (chosen) | Native child web view |
| --- | --- | --- |
| Moving, tabbing, saved views | Works like any card | Position synced by hand |
| Menus and popups over it | Drawn on top | Hidden behind it |
| Tauri support | Stable | Behind the `unstable` flag |
| Devtools | The window's inspector, with the page as a frame | One inspector for the page alone |
| Address bar | Shows what was entered | Follows the page |

## Use

- **Address bar**: type a URL and press Enter. `3000` or `localhost:3000` work too. Only `http` and `https`.
- **Reload** loads the address again.
- **Size**: fill the card, a device preset, or **Custom** (width × height, 100 to 4000). **Rotate** swaps them. A size larger than the card is scaled down.
- **Devtools** opens the Web Inspector. Open the `<iframe>` in Elements, or pick the frame in the Console. Right-click inside the page also has Inspect Element.
- Address, screens, themes and Sync scroll are saved with the project's layout.

## Several screens

**+ Screen** shows the same page again beside the first, up to four: phone, desktop, then tablet. Each has its own size, Rotate, theme and ✕. All share one scale, so their sizes compare.

- Reload and the address bar act on all of them. Adding or removing a screen does not reload the others.
- **Sync scroll** (on by default) keeps them at the same fraction of the page. Only the page scrolls together, not scrolling boxes inside it. Brisa runs a small script in the frames for this (`app/core/src/preview_scroll.js`).
- They are one browser: cookies and storage are shared, and the user agent and touch support stay those of the desktop.

## Themes

The three buttons set what the page prefers: **System**, **Light** or **Dark**. They act on all screens; with several, each also has its own button.

**Light | Dark** shows the first screen twice, one in each theme. A screen that fills the card is split in halves. Press it again to get the earlier screens back.

WebKit cannot set `prefers-color-scheme` for one frame, so `app/core/src/preview_theme.js` rewrites what asks for it inside the page: `@media` rules, `media` attributes, `matchMedia`, and `color-scheme` where the page supports that theme. It does not reach:

- Style sheets of another origin, frames inside the page, or SVG and other images.
- A theme the page keeps itself, such as a class or a saved choice. Screens share storage.

## Links

Local addresses in a terminal (task output too) are links: click, or ⌘/Ctrl + click, opens them here. In an editor, ⌘/Ctrl + click does.

## Dev server detection

Output of Brisa terminals is searched for local addresses (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`). The newest ones are offered in the card, and an empty card opens the latest by itself. Nothing is probed on the network.

## Limits

- The address bar and reload do not follow links clicked inside the page, nor do the other screens. There is no Back button.
- Sites that forbid framing (`X-Frame-Options`) stay blank. Dev servers do not.
- The page cannot call Brisa or replace its window.

If the devtools or the address bar are not enough, the next step is the native child web view.
