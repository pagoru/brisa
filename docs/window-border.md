# Window border

Linux windows have no frame and no shadow, so a 1 px line marks the window's edge over a dark desktop (issue 0102). Each pixel has the color of the project glow under it, more vivid, and moves with it. Where there is no glow the line is a soft gray.

It is there whenever the page rounds its own corners (`html.round`, see [window-corners.md](window-corners.md)): in every Brisa window, the Preview window too, and not when maximized or full screen. macOS and Windows draw their own window edge, so nothing changes there. There is no setting.

## How it is drawn

All in `app/client/app.css`, in two parts:

- **Tint:** `body::after`, a 1 px border of the text color at 20%, over everything and without pointer events. The layout does not move, and dialogs stay inside the line.
- **Color:** the veil over the glow (`.glow::after`) ends 1 px before the edge, so the bare glow shows there. To make it vivid, the blobs are drawn further from the window color (`--strength`) and the veil is thicker by the same amount. The glow inside the window looks the same, within a few color steps.

| Case | Line |
| --- | --- |
| Glow turned off | The gray tint only |
| Glass window | Tint plus the bare glow, less vivid: the thicker veil would change the glass |
| Light theme | Lower `--strength`, since more would shift the colors inside |
| Dialog open | Its backdrop dims the color; the tint stays |

`--base` is the window color as one number per theme. A color scheme with another window color moves the glow slightly.

Do not use `mix-blend-mode` or a mask for this: over the moving blobs, WebKitGTK ignores the blend and paints a plain gray line, although Chromium shows it well.
