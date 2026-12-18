# Glass window

A translucent window background, opt-in. Settings > Appearance > Glass.

| Key | Values (default first) |
| --- | --- |
| `appearance.windowOpacity` | `100` % (40 to 100): 100 is solid, lower lets the desktop show through |
| `appearance.windowBlur` | `true`: blur behind the window (macOS, KDE Wayland) |

Only the background between and behind the cards turns translucent. Cards, the editor and terminals stay solid so text stays readable.

## Per system

- **macOS:** the window is created transparent (`tauri.macos.conf.json`, `macOSPrivateApi`). With blur on and opacity below 100, the window gets a native vibrancy material (`NSVisualEffectView`, Sidebar) through `set_window_blur` in `glass.rs`. The amount of blur is the system's and cannot be adjusted; opacity sets how much of it shows.
- **Linux:** the window is already transparent (rounded corners). The page lowers its own background opacity, also over the project layer and the glow. On KDE Plasma with Wayland, Brisa asks KWin to blur behind the window through KDE's blur protocol (`org_kde_kwin_blur`, in `glass.rs`, reached over GTK's Wayland surface). The whole window is blurred, so the four corner pixels show a little blur outside the rounded edge. GNOME and X11 have no such request: the window is translucent but sharp. A KDE Blur window rule for Brisa also works there.
- **Windows:** not supported yet; the setting does nothing there.

Cost: no extra work per frame in Brisa. Compositor blur is the compositor's cost.
