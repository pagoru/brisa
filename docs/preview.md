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
- **Size**: fill the card, or a phone, tablet or laptop. **Rotate** swaps width and height. A size larger than the card is scaled down.
- **Devtools** opens the Web Inspector. Open the `<iframe>` in Elements, or pick the frame in the Console. Right-click inside the page also has Inspect Element.
- Address and size are saved with the layout.

## Links

Local addresses in a terminal (task output too) are links: click, or ⌘/Ctrl + click, opens them here. In an editor, ⌘/Ctrl + click does.

## Dev server detection

Output of Brisa terminals is searched for local addresses (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`). The newest ones are offered in the card, and an empty card opens the latest by itself. Nothing is probed on the network.

## Limits

- The address bar and reload do not follow links clicked inside the page. There is no Back button.
- Sites that forbid framing (`X-Frame-Options`) stay blank. Dev servers do not.
- The page cannot call Brisa or replace its window.

If the devtools or the address bar are not enough, the next step is the native child web view.
