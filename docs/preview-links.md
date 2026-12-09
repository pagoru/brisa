# Web Preview links

Hovering a link shows its URL in a bubble at the bottom left (the "Software rendering" bubble is at the right). A plain click navigates in the same screen. A link with `target="_blank"`, a Ctrl/Cmd+click, or `window.open` opens in the system browser through the `open_url` command (`app/core/src/open.rs`, only `http`, `https` and `mailto`). Chrome never opens a second window: a page opened by a screen is closed at once (`Target.targetCreated` with `openerId` in `cdp.ts`). Right-click on a link adds **Open link in browser**. The page script is `app/client/preview/page.js`.

