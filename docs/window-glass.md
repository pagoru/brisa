# Glass window

A translucent window background, opt-in. Settings > Appearance > Glass.

| Key | Values (default first) |
| --- | --- |
| `appearance.windowOpacity` | `100` % (40 to 100): 100 is solid, lower lets the desktop show through |

Only the background between and behind the cards turns translucent, and the project glow fades with it. Cards, the editor and terminals stay solid so text stays readable.

There is no blur setting. Blur behind a window can only come from the compositor, and Brisa does not ask for it. A desktop that blurs translucent windows by itself, or a window rule for Brisa (KDE Plasma has a Blur rule), does it.

## Per system

- **macOS:** the window is created transparent (`tauri.macos.conf.json`, `macOSPrivateApi`).
- **Linux:** the window is already transparent (rounded corners).
- **Windows:** not supported yet; the setting does nothing there.

Cost: no extra work per frame in Brisa.
