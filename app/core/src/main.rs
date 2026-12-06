#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod git;
mod settings;
mod tasks;
mod terminal;
mod types;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(files::Watcher::default())
        .manage(settings::Watcher::default())
        .manage(terminal::Terminals::default())
        .manage(types::Service::default())
        .invoke_handler(tauri::generate_handler![
            files::initial_project,
            files::read_dir,
            files::read_file,
            files::read_bytes,
            files::write_file,
            files::load_workspace,
            files::save_workspace,
            files::watch,
            files::list_files,
            files::unwatch,
            settings::settings_read,
            settings::settings_write,
            settings::settings_write_schema,
            settings::settings_watch,
            git::git_status,
            git::git_branches,
            git::git_switch,
            tasks::find_manifests,
            terminal::pty_spawn,
            terminal::pty_write,
            terminal::pty_resize,
            terminal::pty_kill,
            types::types_start,
            types::types_send,
            types::types_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Brisa");
}
