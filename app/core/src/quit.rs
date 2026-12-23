//! Being told to stop: `kill`, Ctrl+C in the terminal Brisa was started from, or the end of the session.
//! It quits as closing the window does. See docs/recovery.md.

use tauri::AppHandle;

/// Asks the window to hand over what it still holds, after which it calls [`quit`].
#[cfg(unix)]
const ASKED: &str = "quit-asked";
/// For a window that does not answer.
#[cfg(unix)]
const WAIT: std::time::Duration = std::time::Duration::from_secs(2);

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}

/// Whether a signal was turned off for this process, as `nohup` does with a closed terminal's.
#[cfg(unix)]
fn ignored(signal: libc::c_int) -> bool {
    // Safe: with no new action, this only writes what is set now.
    unsafe {
        let mut now: libc::sigaction = std::mem::zeroed();
        libc::sigaction(signal, std::ptr::null(), &mut now) == 0 && now.sa_sigaction == libc::SIG_IGN
    }
}

#[cfg(unix)]
pub fn listen(app: &AppHandle) {
    use tauri::Emitter;
    use tokio::signal::unix::{SignalKind, signal};
    for kind in [SignalKind::terminate(), SignalKind::interrupt(), SignalKind::hangup()] {
        if ignored(kind.as_raw_value()) {
            continue;
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let Ok(mut signals) = signal(kind) else { return };
            signals.recv().await;
            let _ = app.emit(ASKED, ());
            // A second one does not wait.
            let _ = tokio::time::timeout(WAIT, signals.recv()).await;
            app.exit(0);
        });
    }
}

#[cfg(all(test, unix))]
mod tests {
    #[test]
    fn a_signal_that_nohup_turned_off_stays_off() {
        // One that nothing in the tests uses.
        assert!(!super::ignored(libc::SIGWINCH));
        unsafe { libc::signal(libc::SIGWINCH, libc::SIG_IGN) };
        assert!(super::ignored(libc::SIGWINCH));
        unsafe { libc::signal(libc::SIGWINCH, libc::SIG_DFL) };
    }
}
