//! The screenshot on the clipboard, for a paste in an issue.

/// As PNG in base64. WebKitGTK's paste event leaves pictures out, so GTK is asked, which works on Wayland
/// and X11 alike. Not async: GTK is only used on the main thread, where such a command runs.
#[cfg(target_os = "linux")]
#[tauri::command]
pub fn issues_clipboard_image() -> Result<Option<String>, String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let Some(picture) = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).wait_for_image() else { return Ok(None) };
    let png = picture.save_to_bufferv("png", &[]).map_err(|e| format!("The picture could not be read: {e}"))?;
    Ok(Some(STANDARD.encode(png)))
}

/// Elsewhere the paste event has the picture already.
#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub fn issues_clipboard_image() -> Result<Option<String>, String> {
    Ok(None)
}
