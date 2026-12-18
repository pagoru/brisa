# Project templates

**New Project… > New** creates a project from a starter template: a hello world file and the root config that runs it. Pick **Empty** for no files at all.

Choose a language, then either a folder and name (the project is `<folder>/<name>`, new or empty, and `git init` runs) or **Temporary**, which makes a [temporary project](temp-projects.md). Run it from the Tasks card or Shift+F10.

| Template | Files | Run |
| --- | --- | --- |
| Deno (TypeScript) | `main.ts`, `deno.json` | task `start` |
| Node.js (JavaScript) | `index.js`, `package.json` | script `start` |
| Node.js (TypeScript) | `index.ts`, `package.json` | script `start` (`node index.ts`, needs Node 22.18 or newer) |
| Rust | `Cargo.toml`, `src/main.rs`, `.gitignore` | `cargo run` |
| PHP | `index.php`, `composer.json`, `.gitignore` | script `start` |
| Empty | none | none |

Cmd+Shift+N and `brisa --temp` skip the dialog and use Deno.

## Adding a language

When a language gets support, add its template in `app/core/src/templates.rs` (`TEMPLATES`) and a row above. Use the config its tooling reads for tasks, such as `deno.json` tasks or `package.json` scripts. Lua, once merged, needs a `main.lua` row.

Code: `app/core/src/templates.rs`, `project_create` in `app/core/src/projects.rs`, `app/client/NewProject.tsx`.
