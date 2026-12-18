//! The glass window: macOS blurs what is behind the window (vibrancy). On Linux Wayland the window
//! asks KDE's compositor for the blur (`org_kde_kwin_blur`); WebKitGTK has no call of its own, and
//! other compositors, GNOME included, have no such protocol. See docs/window-glass.md.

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
    #[cfg(target_os = "linux")]
    {
        let target = window.clone();
        let _ = window.run_on_main_thread(move || linux::set(&target, enabled));
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    let _ = (window, enabled);
}

#[cfg(target_os = "linux")]
mod linux {
    use gtk::glib::object::ObjectType;
    use gtk::prelude::*;
    use std::ffi::c_void;
    use std::sync::Mutex;
    use wayland_client::{
        Connection, Dispatch, Proxy, QueueHandle,
        backend::{Backend, ObjectId},
        globals::{GlobalListContents, registry_queue_init},
        protocol::{wl_registry::WlRegistry, wl_surface::WlSurface},
    };
    use wayland_protocols_plasma::blur::client::{
        org_kde_kwin_blur::OrgKdeKwinBlur, org_kde_kwin_blur_manager::OrgKdeKwinBlurManager,
    };

    unsafe extern "C" {
        fn gdk_wayland_display_get_wl_display(display: *mut c_void) -> *mut c_void;
        fn gdk_wayland_window_get_wl_surface(window: *mut c_void) -> *mut c_void;
    }

    /// With BRISA_DEBUG_GLASS set, says what happened on stderr.
    fn step(message: &str) {
        if std::env::var_os("BRISA_DEBUG_GLASS").is_some() {
            eprintln!("glass: {message}");
        }
    }

    struct State;

    impl Dispatch<WlRegistry, GlobalListContents> for State {
        fn event(_: &mut Self, _: &WlRegistry, _: <WlRegistry as Proxy>::Event, _: &GlobalListContents, _: &Connection, _: &QueueHandle<Self>) {}
    }
    impl Dispatch<OrgKdeKwinBlurManager, ()> for State {
        fn event(_: &mut Self, _: &OrgKdeKwinBlurManager, _: <OrgKdeKwinBlurManager as Proxy>::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
    }
    impl Dispatch<OrgKdeKwinBlur, ()> for State {
        fn event(_: &mut Self, _: &OrgKdeKwinBlur, _: <OrgKdeKwinBlur as Proxy>::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
    }

    /// What was asked last, so the same surface is not asked twice. GTK replaces the surface when the
    /// window is hidden and shown again, which is why the page asks again on focus.
    static LAST: Mutex<Option<(usize, bool)>> = Mutex::new(None);

    pub fn set(window: &tauri::WebviewWindow, enabled: bool) {
        if try_set(window, enabled).is_none() && std::env::var_os("BRISA_DEBUG_GLASS").is_some() {
            eprintln!("glass: blur request did not apply");
        }
    }

    fn try_set(window: &tauri::WebviewWindow, enabled: bool) -> Option<()> {
        let display = gtk::gdk::Display::default()?;
        if !display.type_().name().contains("Wayland") {
            step("not a Wayland display");
            return None;
        }
        let gtk_window = window.gtk_window().ok()?;
        let gdk_window = gtk_window.window()?;
        // SAFETY: both are live GDK objects of the Wayland backend, checked above.
        let (wl_display, wl_surface) = unsafe {
            (
                gdk_wayland_display_get_wl_display(display.as_ptr() as *mut c_void),
                gdk_wayland_window_get_wl_surface(gdk_window.as_ptr() as *mut c_void),
            )
        };
        if wl_display.is_null() || wl_surface.is_null() {
            step("no wayland surface yet");
            return None;
        }
        let mut last = LAST.lock().ok()?;
        if *last == Some((wl_surface as usize, enabled)) {
            return Some(());
        }

        // SAFETY: GTK owns the display and keeps it open for the life of the app.
        let backend = unsafe { Backend::from_foreign_display(wl_display.cast()) };
        let connection = Connection::from_backend(backend);
        let (globals, mut queue) = registry_queue_init::<State>(&connection).ok()?;
        let handle = queue.handle();
        let manager: OrgKdeKwinBlurManager = match globals.bind(&handle, 1..=1, ()) {
            Ok(manager) => manager,
            Err(e) => {
                step(&format!("no blur manager: {e}"));
                return None;
            }
        };
        // SAFETY: the pointer is the live `wl_surface` of the window.
        let id = unsafe { ObjectId::from_ptr(WlSurface::interface(), wl_surface.cast()) }.ok()?;
        let surface = WlSurface::from_id(&connection, id).ok()?;
        if enabled {
            // No region: the whole window.
            manager.create(&surface, &handle, ()).commit();
        } else {
            manager.unset(&surface);
        }
        surface.commit();
        queue.roundtrip(&mut State).ok()?;
        step(&format!("blur {enabled} sent"));
        *last = Some((wl_surface as usize, enabled));
        Some(())
    }
}
