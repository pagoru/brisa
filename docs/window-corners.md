# Window corners

| OS | Corners |
| --- | --- |
| macOS | Rounded by the system (the title bar is only hidden), and square when full screen |
| Linux | Transparent window; the page rounds its own corners (card radius + gap, 14 px by default, `html.round` in `app/client/app.css`). Square when maximized or full screen. No shadow, and a half-tiled window keeps its rounded corners. Without a compositor the corners show black |
| Windows | Windows 11 rounds the frameless window itself; Windows 10 stays square. Not changed |

The line around the window: [window-border.md](window-border.md).

Linux code: `app/client/roundedWindow.ts` toggles the class. GTK can report the old state on the resize event, so it reads the state again at 0, 120, 400 and 1000 ms after each resize or focus change, and a window that fills its monitor stays square (0032). `transparent` is set in `app/core/tauri.linux.conf.json`. Untested on real Wayland and X11.

Restart (0038): the old window is hidden before exit and the new process starts 300 ms after the old one ends. The page starts with `html.round` and drops it only when the window reports maximized or full screen.

First picture (0190): the page draws nothing until the settings are loaded (`html.ready`, set in `main.tsx`). Before, the empty window showed first with the default radius, and with a larger `appearance.cornerRadius` that picture could stay behind the corners: a transparent pixel does not cover what was there.

Dialogs (0045, 0047): portals and fixed overlays live in `body`, outside `#root`, so per-overlay radii (0045) still let corners overflow. Under `html.round`, `body` has the radius, `overflow: hidden` and `contain: paint`, which clips every descendant (fixed ones too) at the one rounded edge. `#root` only paints the background.

## Inside the window

Cards, tabs, buttons, menus and rows share one radius, `--radius` in `app/client/tokens.css`.
