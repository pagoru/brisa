# Web Preview engines

## Chrome engine

The system's web view is WebKit on macOS and Linux, which draws form controls, fonts and some CSS unlike Chrome. So Brisa starts the installed Chrome, Chromium or Edge headless, shows its frames in the card and sends it the mouse and keyboard. No browser is bundled.

- `app/core/src/chrome.rs` finds, starts and stops it. On Linux it must be on the `PATH` (Flatpak is not found).
- `app/client/preview/cdp.ts` talks the DevTools protocol over `127.0.0.1`. Chrome only accepts Brisa's window and its own DevTools page as origins.
- Cookies and storage are kept in Brisa's cache folder, apart from the browser you use. A second Brisa shares the browser of the first; when the first quits, its pages load again.
- **Devtools** opens Chrome's tools for the last used screen, in a window of its own. They drop the screen's theme until the pointer is over it again.
- If Brisa is killed, the headless browser stays running and the next start uses it.

Headless Chrome draws no cursor, dropdown lists or dialogs, so Brisa draws them. The page itself, closed `select` boxes included, is Chrome's.

Not available: file pickers, date and color popups, right-click menus, sound controls of the browser, and links that open a new window.

## System engine

The page is an `<iframe>` in Brisa's own web view. Its Devtools are the window's Web Inspector, with the page as a frame.

It cannot set `prefers-color-scheme` for one frame, so `app/core/src/preview_theme.js` rewrites what asks for it: `@media` rules, `media` attributes, `matchMedia` and `color-scheme`. It does not reach:

- Style sheets of another origin, frames inside the page, or SVG and other images.
- A theme the page keeps itself, such as a class or a saved choice. Screens share storage.

Sites that forbid framing (`X-Frame-Options`) stay blank, and the page cannot call Brisa or replace its window.
