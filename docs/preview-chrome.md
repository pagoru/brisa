# Web Preview rendering

## How

The system's web view is WebKit on macOS and Linux, which draws form controls, fonts and some CSS unlike Chrome. So Brisa starts the installed Chrome, Chromium or Edge headless, shows its frames in the card and sends it the mouse and keyboard. No browser is bundled: without one, the card says so.

- `app/core/src/chrome.rs` finds, starts and stops it. On Linux it must be on the `PATH` (Flatpak is not found).
- `app/client/preview/cdp.ts` talks the DevTools protocol over `127.0.0.1`. Chrome only accepts Brisa's window and its own DevTools page as origins.
- Cookies and storage are kept in Brisa's app data folder (`chrome/`), apart from the browser you use, per site (host and port). Cookies without an expiry are kept too (the profile is set to continue where it left off). When it quits, Brisa sends `Browser.close` over the DevTools socket and waits up to 10 seconds: headless Chrome writes localStorage and cookies on that, but not on SIGTERM (it ends without writing). A signal is only the fallback. Check with `node scripts/preview-storage-repro.mjs <chrome> CLOSE|TERM|KILL`. A profile in the old cache folder is moved once. Settings > Preview > **Clear preview data** stops the browser and deletes the profile. A second Brisa shares the browser of the first; when the first quits, its pages load again.
- **Hard close.** Chrome writes localStorage and cookies lazily, so a kill (force quit, crash, `kill -9`) can lose them even with a persistent profile. So Brisa keeps its own copy in `preview-store.json` (app data folder). Every 1.5 seconds `app/client/preview/persist.ts` saves each open page's localStorage (per origin, only on change) and the browser's cookies. Clear preview data deletes it. A page that opens with an empty localStorage gets its origin's copy back, before the page runs; a browser that starts gets the cookies set back. Up to 1.5 seconds of changes can still be lost. Not covered: sessionStorage, IndexedDB. The origin includes the port, so a dev server on another port is another site.
- To check it: open a page, run `localStorage.a = 1`, wait 3 seconds, `kill -9` Brisa and its Chrome, start Brisa and load the page: `localStorage.a` is `1`.
- **Devtools** shows Chrome's tools for the last used screen in a card under the preview (the tools page of the preview browser, in a frame). Press it again to close the card. They drop the screen's theme until the pointer is over it again.
- If Brisa is killed, the headless browser stays running and the next start uses it.

Headless Chrome draws no cursor, dropdown lists or dialogs, so Brisa draws them. The page itself, closed `select` boxes included, is Chrome's.

## Hardware acceleration

Setting `preview.hardwareAcceleration`: `auto` (default, no flags: Chrome uses the GPU when it can), `on` (also `--ignore-gpu-blocklist`, GPU rasterization, zero-copy) or `off` (`--disable-gpu`). It is global, since one browser draws every project. Changing it restarts the browser. Brisa asks Chrome (`SystemInfo.getInfo`) and shows "Software rendering" over the preview when the GPU is not used. Limits: headless Chrome on Linux without a display or working GPU drivers (common over SSH, in containers or on Wayland-only setups) falls back to SwiftShader; VA-API video decoding is not enabled.

## Limits

Not available: file pickers, date and color popups, Chrome's own right-click menu (Brisa draws its own), sound controls of the browser, and links that open a new window.
