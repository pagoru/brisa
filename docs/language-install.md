# Installing language tools

Settings > Languages installs what each language needs with one click. **Install** is next to a missing program and **Install all** at the top of the Tools card of each language. A run is one [background task](background-tasks.md) with its steps and any error; **Retry** runs it again. Afterwards the page looks for the programs again.

## What Brisa installs

Only downloads into its own cache. It never runs a system package manager, `sudo` or a shell profile edit.

| Program | Source | Where |
| --- | --- | --- |
| deno | Latest release, dl.deno.land, SHA-256 checked | `~/.cache/brisa/toolchains/deno/<version>/` |
| node | Latest LTS, nodejs.org, SHA-256 checked | `~/.cache/brisa/toolchains/node/<version>/` |
| rust-analyzer | Latest GitHub release. No checksum is published, so only HTTPS vouches for it | `~/.cache/brisa/tools/rust-analyzer/` |
| lua-language-server | Latest GitHub release of LuaLS. No checksum is published, so only HTTPS vouches for it | `~/.cache/brisa/tools/lua-language-server/` |
| pyright-langserver | npm (`pyright`), with its dependencies. Installs Node first if there is none | `~/.cache/brisa/tools/pyright-langserver/` |
| intelephense | npm, with its dependencies. Installs Node first if there is none | `~/.cache/brisa/tools/intelephense/` |

Brisa's own Prettier, for [formatting](formatting.md), is not listed there: it downloads when first asked for.

Windows: `%LOCALAPPDATA%\BrisaCommand` instead of `~/.cache/brisa`. Delete a folder to remove the program. A program already found is never downloaded again.

## What it cannot install

Shown with their command or link, and the line "Brisa cannot install this one itself":

- **cargo, rustc, rustfmt**: rustup changes your shell profile and `~/.cargo`.
- **python3, uv, ruff, basedpyright**: they come from your system or a Python tool.
- **php, composer, phpactor**: PHP is built per system, and phpactor and Composer need it.

## How installed programs are found

After the `PATH` and the usual folders (see [languages.md](languages.md)), so your own installs win. They serve Brisa itself: language servers and the checks in Settings. Terminals and tasks still use the [pinned toolchain](toolchain.md) in `brisa.json`.

## Adding a language

1. Mark each program Brisa can download with `auto: true` in `app/client/languages/languages.ts`. Leave the rest with `install`: a command or a link.
2. Add its installer to `app/core/src/language_install.rs`: put the name in `INSTALLABLE`, a branch in `install_program`, and its folder in `own_folders`.
3. Download into `~/.cache/brisa/tools/<name>/` through a staging folder, then rename it, so a failed install leaves nothing. Check a published checksum when there is one; say in the table above when there is not.
4. Report steps through `progress`. Return an error that says what to do.
5. Add the rows above and the "cannot install" line, then add it to [language-servers.md](language-servers.md).

Code: `app/core/src/language_install.rs`, `app/client/languages/install.ts`, `app/client/settings/LanguagePanel.tsx`, `InstallEverything.tsx`.
