#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod terminal;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(files::Watcher::default())
        .manage(terminal::Terminals::default())
        .invoke_handler(tauri::generate_handler![
            files::read_dir,
            files::read_file,
            files::read_bytes,
            files::write_file,
            files::load_workspace,
            files::save_workspace,
            files::watch,
            terminal::pty_spawn,
            terminal::pty_write,
            terminal::pty_resize,
            terminal::pty_kill,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Brisa");
}
