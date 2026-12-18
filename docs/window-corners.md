# Window corners

| OS | Corners |
| --- | --- |
| macOS | Rounded by the system (the title bar is only hidden), and square when full screen |
| Linux | Transparent window; the page rounds its own corners (card radius + gap, 14 px, `html.round` in `app/client/app.css`). Square when maximized or full screen. No shadow, and a half-tiled window keeps its rounded corners. Without a compositor the corners show black |
| Windows | Windows 11 rounds the frameless window itself; Windows 10 stays square. Not changed |

Linux code: `app/client/roundedWindow.ts` toggles the class. GTK can report the old state on the resize event, so it reads the state again at 0, 120, 400 and 1000 ms after each resize or focus change, and a window that fills its monitor stays square (0032). `transparent` is set in `app/core/tauri.linux.conf.json`. Untested on real Wayland and X11.

Restart (0038): the old window is hidden before exit and the new process starts 300 ms after the old one ends. The page starts with `html.round` and drops it only when the window reports maximized or full screen.
