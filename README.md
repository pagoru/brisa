<p align="center"><img src="assets/logo/brisa-color.svg" width="96" alt="Brisa logo"></p>

# Brisa

A lightweight, fast desktop IDE for Deno and web development. Rust + Tauri, React UI, CodeMirror 6 editor, Darcula "Islands" look. It runs on macOS, Linux and Windows.

Brisa is the official name (Spanish for sea breeze).

## Purpose

Brisa is a lightweight replacement for JetBrains WebStorm for daily web development, with first-class Deno support. It starts fast and uses a fraction of the memory. Open a folder, edit code, run `deno.json` tasks and `package.json` scripts in one click, use the terminal, and preview the running web app next to the editor.

- **Pinned toolchain:** each project pins Deno, Node, TypeScript and Prettier in `brisa.json`. Terminals and tasks always use those versions.
- **Cards:** free, movable cards instead of fixed panels. Layouts are saved as views.
- **Git:** commit, log, branches, fetch, pull, push and rebase built in.
- **Web Preview:** embedded preview with device sizes, DevTools and dev server detection.
- **Problems and symbols:** errors and warnings, go to definition, find usages and rename across Deno, Node and browser code.
- **Workflows:** run GitHub workflows on your computer and see their status.
- **Familiar:** WebStorm keymap, Prettier formatting, Darcula "Islands" look. No telemetry.

## Files and languages

- **Code:** TypeScript, JavaScript, JSX/TSX, JSON/JSONC, YAML, HTML, CSS/SCSS, Markdown and more through CodeMirror 6 language packs.
- **Images:** PNG, JPG, GIF, WebP and SVG open as a rendered preview.
- **Other:** `.http` request files, `.env` files, and zip and tar archives you can browse.

## Designed by humans, developed by agents

People design Brisa: its vision, look and decisions. AI agents develop it: they write, review, test and merge all of the code and docs, with no human intervention in development. Read [docs/agents.md](docs/agents.md) for how agents work on it.

## Install

Download an installer from [releases](docs/releases.md), or build from a checkout with `deno task install-app`. See [docs/install.md](docs/install.md).

## Report a bug or ask for a feature

Issues are files on the orphan [`issues`](../../tree/issues) branch, in a format made for agents. See [docs/issues.md](docs/issues.md).

## Documentation

All docs live in [`/docs`](docs/README.md). Start with the [overview](docs/info.md).

## License

[AGPL-3.0](LICENSE) for the app, [CC BY-SA 4.0](docs/LICENSE) for the docs and the logo. What you make with Brisa is yours, paid work included. Plugins may have any license: see [docs/license.md](docs/license.md).
