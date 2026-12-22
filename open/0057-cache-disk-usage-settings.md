---
id: "0057"
type: feature
status: in-progress
priority: p2
area: settings
summary: Settings shows how much disk each Brisa cache uses and clears each one, or all, with a button
assignee: "Claude"
resolution: ""
created: 2026-12-19
---

## Description

Brisa keeps several caches and downloads in different places, and the user cannot see how big they are. Add a Settings > Storage (or Cache) section that lists each cache with its size on disk and a Clear button, plus one "Clear all" button and the total. Extend the `button` setting type and the `registry.clearCache` pattern from issue 0052 (`app/client/settings/schema.ts`, `controls.tsx`, `registry_cache_clear` in `registry.rs`).

Cache locations found in the repo (verify each; `app_cache_dir` and `app_data_dir` are Tauri paths):

| Cache | Location | Source | Safe to clear |
|---|---|---|---|
| Package search | `<app_cache_dir>/registry/cache.json` | `registry.rs` | yes (refetched) |
| Standard library index | `<app_cache_dir>/registry/std-index.json` | `registry.rs` `index_path` | yes (rebuilt, ~hundreds of requests) |
| TypeScript import maps | `<app_cache_dir>/typescript-<version>.json` | `types.rs` `import_map` | yes (rewritten on use) |
| Scratch projects | `<app_cache_dir>/brisa-temp/` | `temp.rs` | NO while a session uses it; warn, clear only unused ones |
| Problems cache | `<app_data_dir>/problems-cache/` | `problems_cache.rs` (has `problems_cache_clear`, returns bytes freed) | yes |
| Downloaded runtimes (Deno, Node, TypeScript, Prettier) | `~/.cache/brisa/toolchains/<tool>/<version>` (Windows `%LOCALAPPDATA%\BrisaCommand\toolchains`) | `toolchain/mod.rs` `cache()` | yes, but re-downloaded on next use; show it per tool and version, and do not delete versions pinned by an open project without a warning |
| Language servers | `~/.cache/brisa/tools/` (rust-analyzer, lua-language-server, intelephense) | `toolchain/mod.rs` `tools()`, `language_install.rs` | yes (reinstall on demand) |
| Per-project state | `<project>/.brisa/` (`workspace.json`, `workflow-runs.json`, `problems.json`, `http/`) | `files.rs` `cache_file`, `http.rs` | only `http/` and run history; never `workspace.json` layout without asking |
| Update download | `<temp_dir>/brisa-update-<pid>` | `update.rs` | yes, if left behind |
| Browser profile | `<app_data_dir>/chrome` | `chrome.rs` | user data (logins), list it separately and confirm |

## Steps to reproduce

n/a

## Expected

- Settings has a section listing each cache above with its size (human readable, for example 42.3 MB) and a Clear button; a total and a "Clear all" button sit at the top.
- Sizes are computed in Rust (new commands, for example `cache_usage` and `cache_clear(kind)`), off the UI thread, and do not block opening Settings; show "Calculating..." first, then a Refresh action.
- Clearing reports the bytes freed, like `problems_cache_clear`, and the list refreshes.
- Items that cost a re-download (runtimes, language servers) ask for confirmation first and name what is lost. Scratch projects in use and runtimes pinned by an open project are skipped or flagged.
- Browser profile and per-project `workspace.json` are not cleared by "Clear all".

## Actual

Only the package search cache has a Clear button (`registry.cache`); sizes are not shown anywhere.

## Environment

- Brisa version / commit: master f2e9851
- OS and version: all (macOS main, Linux)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Rust command returns the size of every cache listed above (missing folder counts as 0).
- [ ] Per-cache Clear and Clear all work, with the safety rules above.
- [ ] The existing `registry.cache` button moves into the new section or reuses its code.
- [ ] Rust tests cover size calculation and clearing in a temp folder; client test covers the list.
- [ ] Docs updated (settings doc and a list of cache locations in `/docs`, under 4 KB per file).

## Notes

Related: 0052 (Clear cache button and `button` setting type). Cache locations are split between the app cache dir, the app data dir and `~/.cache/brisa`; consider moving all of them under one root later, not in this issue.
