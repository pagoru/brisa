//! The glass window: macOS blurs what is behind the window (vibrancy). Linux has no such call in
//! WebKitGTK, so there the page only turns translucent and the compositor may blur it. See
//! docs/window-glass.md.

/// Turns the blur behind the window on or off. Does nothing where the system cannot do it.
#[tauri::command]
pub fn set_window_blur(window: tauri::WebviewWindow, enabled: bool) {
    #[cfg(target_os = "macos")]
    {
        use tauri::window::{Effect, EffectState, EffectsBuilder};
        let effects = enabled.then(|| {
            EffectsBuilder::new()
                .effect(Effect::Sidebar)
                .state(EffectState::Active)
                .build()
        });
        let _ = window.set_effects(effects);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, enabled);
}
