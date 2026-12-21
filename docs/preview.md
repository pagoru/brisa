# Web Preview card

Shows a running web project inside Brisa. Add it with the **+** button.

Pages are drawn by the installed Chrome, Chromium or Edge. See [preview-chrome.md](preview-chrome.md).

Settings > Preview can open it in a window of its own instead. See [preview-window.md](preview-window.md).

## Use

- **Address bar**: type a URL and press Enter. `3000` or `localhost:3000` work too. Only `http` and `https`.
- **Reload** loads the address again.
- **Size**: fill the card, a device preset, or **Custom** (width × height, 100 to 4000). **Rotate** swaps them. A size larger than the card is scaled down.
- **Right-click** on the page opens a menu: Back, Forward, Reload, Hard reload (ignores the cache) and **Inspect element**. Inspect picks the element under the pointer first, opens the Devtools card if needed, and selects it in Elements (asked again while the tools connect).
- **Devtools** shows the developer tools in a card under the preview, always a card of its own, never a tab of the preview.
- Address, screens, themes and Sync scroll are saved with the project's layout.

## HTML files of the project

**Open in Preview**, when right-clicking an `.html` or `.htm` file in the Project card, shows it here without a dev server. Search actions has it for the file being edited.

- Relative links work, and so do module scripts and paths from the root: `/css/site.css` is in the project folder. A folder shows its `index.html`.
- Saving the page, or a file it loads, reloads it.
- Brisa serves the files on `127.0.0.1`, at a free port that changes each time, and only while the card shows such a page. The card remembers the file, not the address.
- Nothing outside the project is served, not even through links, nor `.env` files, `.git` and `.brisa`. Other websites are refused, by `Host`, `Origin` and `Sec-Fetch-Site`.

Code: `app/core/src/pages.rs` and `app/client/preview/pages.ts`.

## Several screens

**+ Screen** shows the same page again beside the first, up to four: phone, desktop, then tablet. Each has its own size, Rotate, theme and ✕. All share one scale, so their sizes compare.

- Reload and the address bar act on all of them. Adding or removing a screen does not reload the others.
- **Sync scroll** (on by default) keeps them at the same fraction of the page. Only the page scrolls together, not scrolling boxes inside it. Brisa runs a small script in the pages for this.
- They are one browser: cookies and storage are shared, and the user agent and touch support stay those of the desktop.

## Themes

The three buttons set what the page prefers: **System**, **Light** or **Dark**. They act on all screens; with several, each also has its own button.

**Light | Dark** shows the first screen twice, one in each theme. A screen that fills the card is split in halves. Press it again to get the earlier screens back.

## Links

Local addresses in a terminal (task output too) are links: click, or ⌘/Ctrl + click, opens them here. In an editor, ⌘/Ctrl + click does.

## Dev server detection

Output of Brisa terminals is searched for local addresses (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`). The newest ones are offered in the card, and an empty card opens the latest by itself. Nothing is probed on the network.

## Restarts

A page opened from a terminal's server follows that server. When the same terminal prints the page's address again (a restart on the same port), the page reloads. When it prints another port and not the page's own within 1.5 seconds, the page moves to the new port and keeps its path. Pages typed by hand, or from a server in another terminal, are left alone.

## Limits

The address bar and reload do not follow links clicked inside the page, nor do the other screens. The toolbar has no Back button; use the right-click menu. See also [what Chrome cannot do here](preview-chrome.md#limits).

## Turning it off per project

Settings > Project > Web Preview has "Detect servers and render", on by default. Off writes `"preview": { "detect": false }` to `brisa.json`. Then the project's terminals' ports are not read (and are not read at all when no open project has it on), and the Preview card renders nothing and shows a note.
