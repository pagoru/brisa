//! `brisa://update?commit=<hash>` links: the window asks, then installs that commit like
//! Settings > Updates > Install a commit. See docs/app-links.md.

use tauri::{AppHandle, Emitter};
use tauri_plugin_deep_link::DeepLinkExt;

/// Sent to the windows with the hash of a link that asks to install a commit.
const INSTALL_LINK: &str = "install-link";

/// The commit hash of `brisa://update?commit=<hash>`: 7 to 40 hex digits, nothing else.
fn commit(link: &str) -> Option<String> {
    let rest = link.strip_prefix("brisa://update")?;
    let query = rest.strip_prefix('?').or_else(|| rest.strip_prefix("/?"))?;
    let query = query.split('#').next()?;
    let hash = query.split('&').find_map(|pair| pair.strip_prefix("commit="))?;
    let valid = (7..=40).contains(&hash.len()) && hash.chars().all(|c| c.is_ascii_hexdigit());
    valid.then(|| hash.to_ascii_lowercase())
}

pub fn listen(app: &AppHandle) {
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            if let Some(hash) = commit(url.as_str()) {
                let _ = handle.emit(INSTALL_LINK, hash);
            }
        }
    });
    // Linux and Windows register the scheme when the app starts, no installer needed.
    #[cfg(any(target_os = "linux", windows))]
    if !cfg!(debug_assertions) {
        let _ = app.deep_link().register_all();
    }
}

#[cfg(test)]
mod tests {
    use super::commit;

    #[test]
    fn reads_the_commit() {
        assert_eq!(commit("brisa://update?commit=ABCDEF1"), Some("abcdef1".into()));
        assert_eq!(commit("brisa://update/?x=1&commit=0123456789abcdef0123456789abcdef01234567#a").map(|c| c.len()), Some(40));
    }

    #[test]
    fn refuses_anything_else() {
        assert_eq!(commit("brisa://update?commit=abc"), None);
        assert_eq!(commit("brisa://update?commit=zzzzzzzz"), None);
        assert_eq!(commit("brisa://update?commit=abcdef1;rm"), None);
        assert_eq!(commit("brisa://open?commit=abcdef1"), None);
        assert_eq!(commit("https://update?commit=abcdef1"), None);
    }
}
