# Open questions

Answered questions moved to [decisions.md](decisions.md). These are still open.

## Frontend

- **Q-UI. UI framework.** For the Tauri web UI: SolidJS (recommended: tiny, fast, no virtual DOM), Svelte, or plain TS with web components? React is possible but heavier.
- **Q-ED. Editor engine.** OK with CodeMirror 6 ([editor-engine.md](editor-engine.md))?

## Project config (Q-CFG)

- **File name.** `ide.json` until there is a name (then `brisa.json` or similar)? Or a folder like `.brisa/config.json`?
- **Commit it?** Should the file be committed (team shares versions) or local only?
- **Other pins.** Besides Deno, Node and the package manager: Bun? TypeScript version? Env vars?
- **Downloads.** OK for the IDE to download runtimes automatically, or ask each time?

## Editor and running

- **Keymap.** Copy WebStorm's default keymap? Mac or Windows/Linux layout?
- **Vim mode.** Needed?
- **Extra languages.** YAML, Rust, SQL, Docker, shell: needed?
- **Formatting.** `deno fmt` for Deno and Prettier/Biome for Node? Format on save?
- **Tests.** Test runner UI, or running tests as tasks is enough at first?
- **Run panel vs terminal.** Tasks in their own run panel (like WebStorm) or as terminal tabs?
- **AI features.** Any, now or later?

## Preview

- **Preview needs.** Just view and reload, or also DevTools, device sizes, console?
- **Engine.** OK that the preview uses the OS web engine (Safari's on macOS, Edge WebView2 on Windows, WebKitGTK on Linux)?

## Git

- **Daily git features.** Which do you use most (commit, diff, branches, rebase, blame, conflicts)? Phase 1 list in [git.md](git.md).

## Platforms and process

- **Main OS.** Which OS do you use most, so it gets tested first?
- **Distribution.** GitHub releases, Homebrew, winget, AUR/Flatpak?
- **Telemetry.** None at all, right?
- **iPhone (later).** Edit-only, or connect to a remote machine?
