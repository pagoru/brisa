# Glass window

A translucent window background, opt-in. Settings > Appearance > Glass.

| Key | Values (default first) |
| --- | --- |
| `appearance.windowOpacity` | `100` % (40 to 100): 100 is solid, lower lets the desktop show through |
| `appearance.windowBlur` | `true`: blur behind the window (macOS) |

Only the background between and behind the cards turns translucent. Cards, the editor and terminals stay solid so text stays readable.

## Per system

- **macOS:** the window is created transparent (`tauri.macos.conf.json`, `macOSPrivateApi`). With blur on and opacity below 100, the window gets a native vibrancy material (`NSVisualEffectView`, Sidebar) through `set_window_blur` in `glass.rs`. The amount of blur is the system's and cannot be adjusted; opacity sets how much of it shows.
- **Linux:** the window is already transparent (rounded corners). The page lowers its own background opacity. WebKitGTK has no call to blur behind a window, so any blur comes from the compositor: in KDE Plasma, add a window rule that forces Blur for Brisa; GNOME and most others cannot blur. Without that, the window is translucent but sharp.
- **Windows:** not supported yet; the setting does nothing there.

Cost: no extra work per frame in Brisa. Compositor blur is the compositor's cost.
