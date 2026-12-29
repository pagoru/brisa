# Project templates

**New Project…** opens on the **New** tab (the first one, and the default). It creates a project from a starter template: a hello world file and the root config that runs it. Pick **Empty** for no files at all.

Each language shows its logo, name and one line about its files. Below the list are the files the template creates (click one to read it) and the command that runs it, with **Copy**.

Then either keep **Temporary** (the default; see [temporary projects](temp-projects.md)) or uncheck it and give a folder and name: the project is `<folder>/<name>`, new or empty, and **Initialize git** runs `git init`. Run it from the Tasks card or Shift+F10.

| Template | Files (entry first) | Run |
| --- | --- | --- |
| Deno (TypeScript) | `main.ts`, `deno.json` | task `start` |
| Node.js (JavaScript) | `index.js`, `package.json` | script `start` |
| Node.js (TypeScript) | `index.ts`, `package.json` | script `start` (`node index.ts`, needs Node 22.18 or newer) |
| Rust | `src/main.rs`, `Cargo.toml`, `.gitignore` | `cargo run` |
| PHP | `index.php`, `composer.json`, `.gitignore` | script `start` |
| Lua | `main.lua`, `.luarc.json` | `lua main.lua` (needs `lua` on the `PATH`; Lua has no task file, so it is not in the Tasks card) |
| Python | `main.py`, `pyproject.toml`, `.gitignore` | `python3 main.py` |
| Empty | none (opens nothing) | none |

Cmd+Shift+N, File > New Project…, the project menu, the welcome screen, Search Everywhere and `brisa --temp` all open this same dialog on the New tab. Nothing is created until you press **Create and Open**.

The **entry** file is the first one listed. A new temporary project opens it in the editor.

## Adding a language

When a language gets support, add its template in `app/core/src/templates.rs` (`TEMPLATES`) and a row above. Every template must declare its `entry` file (one of its `files`); a test fails without it. Use the config its tooling reads for tasks, such as `deno.json` tasks or `package.json` scripts.

The **From GitHub** tab has the folder to clone into and, when `gh` is not signed in, the [sign-in](github-account.md). Code: `app/core/src/templates.rs`, `project_create` in `app/core/src/projects.rs`, `app/client/NewProject.tsx`.
