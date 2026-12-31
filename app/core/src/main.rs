#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod archive;
mod chat;
mod chrome;
mod db;
mod deeplink;
mod docker;
mod files;
mod format;
mod git;
mod http;
mod issues;
mod krv;
mod language_install;
mod languages;
mod listing;
mod lsp;
mod open;
mod output;
mod pages;
mod php;
mod php_index;
mod plugins;
mod ports;
mod preview_window;
mod presence;
mod print_width;
#[cfg(target_os = "linux")]
mod proc;
mod problems_cache;
mod quit;
mod recovery;
mod s3;
mod projects;
mod registry;
mod registry_scan;
mod schemes;
mod search;
mod settings;
mod spawn;
mod sqlite;
mod stats;
mod storage;
mod sync;
mod sync_github;
mod tasks;
mod github;
mod temp;
mod templates;
mod terminal;
mod todos;
mod toolchain;
mod types;
mod update;
mod usage;
mod vault;
mod watch;
mod window_state;
mod workflows;
mod zips;

use tauri::{Emitter, Manager};

/// Adds New Project… (Cmd+Shift+N) to the File menu. Other systems have no menu bar.
#[cfg(target_os = "macos")]
fn menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = Menu::default(app)?;
    let new_temp = MenuItem::with_id(app, NEW_TEMP, "New Project…", true, Some("Cmd+Shift+N"))?;
    let items = menu.items()?;
    let file = items
        .iter()
        .filter_map(|item| item.as_submenu())
        .find(|submenu| submenu.text().is_ok_and(|text| text == "File"));
    if let Some(file) = file {
        file.prepend_items(&[&new_temp, &PredefinedMenuItem::separator(app)?])?;
    }
    app.set_menu(menu)?;
    Ok(())
}

const NEW_TEMP: &str = "new-temp-project";

/// Commands run on this runtime. Many of them wait on git, `ps` or the disk, so it has far more threads
/// than the default (one per core): a few slow jobs must never keep a quick answer waiting.
fn runtime() {
    if let Ok(runtime) = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(16)
        .max_blocking_threads(256)
        .thread_name("brisa-async")
        .enable_all()
        .build()
    {
        tauri::async_runtime::set(runtime.handle().clone());
        // Lives as long as the app.
        Box::leak(Box::new(runtime));
    }
}

/// Marks a process started for a window of its own: it does not forward to the running app.
pub const NEW_WINDOW: &str = "--new-window";

fn main() {
    if !preview_window::claim() {
        return;
    }
    // `ssh` asks for a passphrase or about a host by starting this program.
    if db::tunnel::askpass() {
        return;
    }
    runtime();
    let builder = tauri::Builder::default();
    // A second launch hands its arguments to the running app and exits: a `brisa://` link is
    // handled there (the deep-link feature forwards it), and a folder or `--temp` is opened in a
    // new process marked `--new-window`, which skips this so it is a window of its own. Every
    // other process registers, so a link always finds a running app.
    #[cfg(any(target_os = "linux", target_os = "macos", windows))]
    let builder = if std::env::args().any(|arg| arg == NEW_WINDOW) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(arg) = args.get(1).filter(|arg| !arg.starts_with("brisa://") && arg.as_str() != NEW_WINDOW) {
                update::open_new(app, Some(arg.as_str()), true);
            }
        }))
    };
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(chrome::devtools_plugin())
        .manage(files::Watcher::default())
        .manage(settings::Watcher::default())
        .manage(recovery::Recovery::default())
        .manage(terminal::Terminals::default())
        .manage(types::Service::default())
        .manage(lsp::Servers::default())
        .manage(update::Updater::new())
        .manage(temp::Temp::default())
        .manage(github::Login::default())
        .manage(http::Running::default())
        .manage(ai::Asked::default())
        .manage(chat::Chats::default())
        .manage(plugins::Watcher::default())
        .manage(plugins::run::Children::default())
        .manage(plugins::wasm::Cores::default())
        .register_uri_scheme_protocol(plugins::SCHEME, |_, request| plugins::serve(&request))
        .manage(registry::Cache::default())
        .manage(db::Databases::default())
        .manage(krv::Krv::default())
        .manage(s3::S3::default())
        .manage(chrome::Chrome::default())
        .manage(chrome::Store::default())
        .manage(pages::Pages::default())
        .manage(window_state::State::default())
        .manage(presence::Sender::default())
        .manage(usage::Usage::default())
        .on_window_event(window_state::track)
        .setup(|app| {
            zips::setup(app.handle());
            window_state::restore(app.handle());
            temp::sweep(app.handle());
            update::auto(app.handle());
            deeplink::listen(app.handle());
            preview_window::watch(app.handle());
            #[cfg(unix)]
            quit::listen(app.handle());
            #[cfg(target_os = "macos")]
            menu(app.handle())?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == NEW_TEMP {
                let _ = app.emit(NEW_TEMP, ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            ai::ai_complete,
            ai::ai_cancel,
            ai::ai_status,
            chat::chat_enable,
            chat::chat_view,
            chat::chat_look,
            chat::chat_do,
            registry::registry_search,
            registry::registry_apply,
            registry::registry_config,
            registry::registry_install,
            registry::registry_cancel,
            registry::library::registry_lookup,
            registry::library::registry_add,
            storage::storage_usage,
            storage::storage_clear,
            archive::archive_list,
            archive::archive_read,
            archive::archive_stamp,
            archive::archive_is_zip,
            files::initial_project,
            files::missing_folders,
            files::read_dir,
            files::read_file,
            files::read_bytes,
            files::write_file,
            files::trash_path,
            files::rename_path,
            files::plan_move,
            files::move_paths,
            files::plan_copy,
            files::copy_paths,
            files::trash_outside,
            files::clipboard_set_files,
            files::clipboard_files,
            files::create_path,
            files::duplicate_path,
            files::reveal_path,
            files::load_workspace,
            files::save_workspace,
            files::load_cache,
            files::save_cache,
            files::watch,
            files::list_files,
            files::relist_files,
            search::find_in_files,
            todos::todo_files,
            git::trust::trust_question,
            git::trust::trust_accept,
            recovery::recovery_hold,
            recovery::recovery_clear,
            recovery::recovery_list,
            recovery::recovery_drop,
            problems_cache::problems_cache_read,
            problems_cache::problems_cache_write,
            problems_cache::problems_cache_clear,
            http::http_send,
            http::http_cancel,
            http::http_history,
            http::http_load,
            http::http_save_body,
            http::http_clear,
            files::unwatch,
            zips::zip_open,
            zips::zip_close,
            zips::zip_state,
            zips::zip_undo,
            zips::zip_redo,
            zips::zip_save,
            zips::zip_discard,
            zips::zip_status,
            schemes::schemes_read,
            schemes::scheme_create,
            settings::settings_read,
            settings::settings_write,
            settings::settings_migrate,
            settings::settings_write_schema,
            settings::settings_watch,
            presence::presence_set,
            settings::views_read,
            settings::views_write,
            sync::sync_fetch,
            sync::sync_apply,
            sync::sync_config_read,
            sync::sync_config_write,
            sync::projects_read,
            sync::projects_write,
            plugins::plugins_read,
            plugins::plugins_write,
            plugins::plugin_forget,
            plugins::plugin_remove,
            plugins::plugins_watch,
            plugins::plugin_code,
            plugins::plugin_data_read,
            plugins::plugin_data_change,
            plugins::plugin_secret_read,
            plugins::plugin_secret_write,
            plugins::files::plugin_file_info,
            plugins::files::plugin_real_paths,
            plugins::files::plugin_folder,
            plugins::files::plugin_files,
            plugins::files::plugin_write_bytes,
            plugins::files::plugin_make_folder,
            plugins::files::plugin_move,
            plugins::run::plugin_run,
            plugins::run::plugin_start,
            plugins::run::plugin_write,
            plugins::run::plugin_stop,
            plugins::run::plugin_find,
            plugins::run::plugin_git,
            plugins::market::plugins_index,
            plugins::market::plugin_install,
            plugins::market::plugin_install_from,
            plugins::market::plugin_newest,
            plugins::market::plugin_publish,
            plugins::net::plugin_fetch,
            plugins::net::plugin_fetch_stop,
            plugins::net::plugin_github,
            plugins::build::plugin_core_build,
            plugins::build::plugin_core_prepare,
            plugins::wasm::plugin_core_start,
            plugins::wasm::plugin_core_run,
            plugins::wasm::plugin_core_answer,
            plugins::wasm::plugin_core_stop,
            plugins::net::plugin_download,
            projects::project_origins,
            sync_github::sync_visibility,
            sync_github::sync_create_repository,
            projects::github_repos,
            projects::project_clone,
            projects::project_git_init,
            projects::git_add_origin,
            sync_github::github_create_repo,
            stats::stats_files,
            stats::stats_history,
            usage::usage_details,
            usage::usage_read,
            usage::usage_stop,
            git::git_status,
            git::git_ignored_in,
            git::git_branches,
            git::branches::git_refs,
            git::branches::git_create_branch,
            git::branches::git_checkout,
            git::branches::git_rename_branch,
            git::branches::git_update_branches,
            git::branches::git_unique_commits,
            git::branches::git_delete_branch,
            git::branches::git_delete_remote_branch,
            git::changes::git_overview,
            git::changes::git_commit,
            git::changes::git_stage,
            git::changes::git_restore,
            git::changes::git_last_commit,
            git::diff::git_working_diff,
            git::diff::git_commit_details,
            git::diff::git_commit_diff,
            git::diff::git_text_at,
            git::log::git_log,
            git::runs::git_runs,
            issues::branch::issues_read,
            issues::branch::issues_init,
            issues::branch::issues_create,
            issues::branch::issues_update,
            issues::branch::issues_send,
            issues::branch::issues_discard,
            issues::branch::issues_image_add,
            issues::branch::issues_image,
            issues::clipboard::issues_clipboard_image,
            issues::github::github_issues,
            issues::github::github_issue_create,
            issues::github::github_issue_edit,
            issues::github::github_issue_comments,
            issues::github::github_issue_comment,
            issues::github::github_issue_branch,
            git::log::git_file_log,
            git::history::git_checkout_commit,
            git::history::git_reset,
            git::history::git_apply,
            git::history::git_merge,
            git::history::git_rebase_plan,
            git::history::git_rebase,
            git::history::git_step,
            git::history::git_resolve,
            git::history::git_conflict,
            git::history::git_conflict_bytes,
            git::history::git_save_merge,
            git::sync::git_fetch,
            git::sync::git_pull,
            git::sync::git_push_plan,
            git::sync::git_push,
            git::sync::git_stash,
            tasks::find_manifests,
            vault::vault_unlock,
            db::db_keychain,
            db::db_connections,
            db::db_save,
            db::db_remove,
            db::db_test,
            db::db_open,
            db::db_close,
            db::db_opened,
            db::db_schemas,
            db::db_show_schema,
            db::db_names,
            db::db_outline,
            db::db_hold,
            db::db_release,
            db::db_apply,
            db::db_page_text,
            db::db_queries,
            db::db_export,
            db::db_query_join,
            db::db_query_latest,
            db::db_query_create,
            db::db_query_read,
            db::db_query_write,
            db::db_query_rename,
            db::db_query_remove,
            db::db_objects,
            db::db_table,
            db::db_page,
            db::db_query,
            db::db_cell,
            db::db_forget,
            db::db_cancel,
            db::mysql::studio::mysql_find,
            db::mysql::studio::mysql_choose,
            db::mysql::studio::mysql_databases,
            db::mysql::studio::mysql_project,
            db::mysql::studio::mysql_guess,
            db::mysql::studio::mysql_setup,
            db::mysql::studio::mysql_default,
            db::mysql::studio::mysql_other,
            db::mysql::studio::mysql_forget,
            db::mysql::studio::mysql_rows,
            db::mysql::studio::mysql_save,
            db::mysql::studio::mysql_insert,
            db::mysql::studio::mysql_refs,
            db::mysql::studio::mysql_try_delete,
            db::mysql::studio::mysql_delete,
            db::mysql::studio::mysql_names,
            db::mysql::studio::mysql_run,
            db::mysql::studio::mysql_end,
            db::mysql::studio::mysql_version,
            db::mysql::studio::mysql_stamp,
            db::mysql::studio::mysql_place,
            db::mysql::studio::mysql_check,
            db::mysql::studio::mysql_apply,
            db::mysql::studio::mysql_undo,
            db::mysql::studio::mysql_migrate,
            db::mysql::studio::mysql_adopt,
            db::mysql::studio::mysql_copy,
            db::mysql::studio::mysql_keep,
            db::mysql::studio::mysql_backups,
            db::mysql::studio::mysql_snapshot,
            db::mysql::studio::mysql_return,
            db::mysql::studio::mysql_drop,
            db::mysql::studio::mysql_file,
            db::mysql::studio::mysql_set,
            db::mysql::studio::mysql_there,
            db::mysql::studio::mysql_paths,
            db::mysql::studio::mysql_clear,
            db::mysql::studio::mysql_drop_database,
            db::mysql::studio::mysql_server,
            db::mysql::studio::mysql_stop,
            db::mysql::studio::mysql_test,
            db::mysql::studio::mysql_fill,
            krv::krv,
            krv::krv_choose,
            krv::krv_secrets,
            krv::krv_file,
            krv::krv_find,
            krv::kv_find,
            krv::krv_stop,
            krv::krv_text,
            s3::s3_connections,
            s3::s3_find,
            s3::s3_save,
            s3::s3_remove,
            s3::s3_trust,
            s3::s3_unlock,
            s3::s3_test,
            s3::s3_sign_in,
            s3::s3_buckets,
            s3::s3_bucket_create,
            s3::s3_bucket_remove,
            s3::s3_bucket,
            s3::s3_bucket_set,
            s3::s3_count,
            s3::s3_abort,
            s3::s3_list,
            s3::s3_search,
            s3::s3_head,
            s3::s3_head_set,
            s3::s3_preview,
            s3::s3_write,
            s3::s3_restore,
            s3::s3_folder,
            s3::s3_copy,
            s3::s3_rename,
            s3::s3_measure,
            s3::s3_delete,
            s3::s3_share,
            s3::s3_plan,
            s3::s3_upload,
            s3::s3_download,
            s3::s3_cancel,
            s3::s3_sync_jobs,
            s3::s3_sync_save,
            s3::s3_sync_compare,
            s3::s3_sync,
            s3::s3_admin_me,
            s3::s3_admin_info,
            s3::s3_admin_buckets,
            s3::s3_admin_quota,
            s3::s3_admin_users,
            s3::s3_admin_user_add,
            s3::s3_admin_user_set,
            s3::s3_admin_user_remove,
            s3::s3_admin_groups,
            s3::s3_admin_group_set,
            s3::s3_admin_group_remove,
            s3::s3_admin_keys,
            s3::s3_admin_key_add,
            s3::s3_admin_key_set,
            s3::s3_admin_key_remove,
            s3::s3_admin_policies,
            s3::s3_admin_policy_set,
            s3::s3_admin_policy_remove,
            s3::s3_admin_config,
            s3::s3_admin_config_set,
            s3::s3_admin_restart,
            s3::s3_admin_tiers,
            s3::s3_admin_tier_add,
            s3::s3_admin_tier_remove,
            s3::s3_admin_heal,
            s3::s3_admin_export,
            s3::s3_admin_import,
            s3::s3_admin_watch,
            s3::s3_env_put,
            sqlite::sqlite,
            docker::compose_files,
            docker::compose_services,
            docker::compose_containers,
            docker::compose_action,
            docker::docker_containers,
            docker::container_action,
            terminal::pty_spawn,
            terminal::pty_write,
            terminal::pty_resize,
            terminal::pty_ready,
            terminal::pty_kill,
            terminal::pty_jobs,
            terminal::pty_ports,
            terminal::pty_exit_code,
            workflows::workflow_command,
            toolchain::toolchain_prepare,
            toolchain::toolchain_pins,
            toolchain::suggest::toolchain_suggest,
            format::format_text,
            format::format_download,
            print_width::print_widths,
            types::types_start,
            types::types_send,
            types::types_stop,
            languages::language_programs,
            language_install::language_install,
            php::php_place,
            php_index::php_index,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            update::update_ready,
            update::update_status,
            update::update_check,
            update::update_offer,
            update::update_start,
            update::update_restart,
            update::open_window,
            preview_window::preview_window_open,
            preview_window::preview_window_mode,
            preview_window::preview_window_share,
            preview_window::preview_window_read,
            preview_window::preview_ports_open,
            temp::temp_create,
            templates::template_list,
            templates::template_entry,
            github::github_status,
            github::github_login,
            github::github_login_cancel,
            github::github_logout,
            projects::project_create,
            temp::temp_discard,
            temp::temp_save,
            open::open_url,
            quit::quit,
            pages::pages_open,
            pages::pages_close,
            pages::pages_changed,
            chrome::chrome_start,
            chrome::chrome_devtools,
            chrome::chrome_clear,
            chrome::chrome_stop,
            chrome::preview_store_get,
            chrome::preview_store_set,
            chrome::preview_debug,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Brisa")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // What the user wrote comes first: whoever stops Brisa may not wait long.
                recovery::finish(app);
                zips::keep_drafts(app);
                // Terminals before temporary projects: what runs in them may be writing there.
                terminal::close_all(&app.state());
                app.state::<db::Databases>().close_all();
                app.state::<krv::Krv>().close_all();
                chat::exit(app);
                window_state::forget();
                preview_window::forget();
                temp::clear(app);
                chrome::note_exit(app);
                chrome::stop(&app.state::<chrome::Chrome>());
                update::relaunch(app);
            }
        });
}
