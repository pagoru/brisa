//! Opens a link in the system's default browser or mail app.

/// Only web and mail links: anything else could start a program.
fn allowed(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    ["http://", "https://", "mailto:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme))
}

#[tauri::command(async)]
pub fn open_url(url: String) -> Result<(), String> {
    if !allowed(&url) {
        return Err("Only http, https and mailto links can be opened".into());
    }
    let mut command = if cfg!(target_os = "macos") {
        crate::spawn::command("open")
    } else if cfg!(windows) {
        let mut it = crate::spawn::command("rundll32");
        it.arg("url.dll,FileProtocolHandler");
        it
    } else {
        crate::spawn::command("xdg-open")
    };
    command
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_web_and_mail() {
        assert!(allowed("https://example.com"));
        assert!(allowed("HTTP://example.com"));
        assert!(allowed("mailto:a@b.c"));
        assert!(!allowed("file:///etc/passwd"));
        assert!(!allowed("javascript:alert(1)"));
        assert!(!allowed("--help"));
    }
}
