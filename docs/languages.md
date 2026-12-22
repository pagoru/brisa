# Languages

Settings > Languages lists the languages on the left, each with its logo, a line about it and what it lacks (**Ready**, **2 to install**). The one selected shows its page on the right: what to install, what was found, how it is doing in the open project, and its settings. The list, the page and the sidebar scroll on their own; long paths and commands scroll sideways.

- **In this project**: whether the [language server](language-servers.md) runs, and why not. **Restart** starts it again. **Check again** looks for the programs once more, as after installing one.
- Each program shows its path and version, with the command or page to get it when it is missing.
- **Does not work** is a program that is there but fails. A common one is rustup's `rust-analyzer`, which exists before the component is installed: `rustup component add rust-analyzer`.

## Installing

Missing programs have **Install**, and each language **Install all**: see [language-install.md](language-install.md).

## Where programs are looked for

The project's pinned [toolchain](project-settings.md) first, then the `PATH`, then the usual folders, since apps started from a menu have a short `PATH`: `~/.cargo/bin`, `~/.local/bin`, `~/.deno/bin`, `~/.bun/bin`, `~/.npm-global/bin`, Composer's `vendor/bin`, Homebrew, `/usr/local/bin` and the Node versions of nvm, newest first. Last come the programs [Brisa installed](language-install.md).

A server made for Node runs with the `node` in its own folder, or else the first one found. The `node` that Deno puts in the `PATH` of its tasks is Deno itself, and is skipped: Intelephense fails in it.

Errors show their main line. **Show more** opens the whole text.

## TypeScript

Covers JavaScript too. It has no settings: Brisa's own service runs in Deno, and the versions are pinned in [Project](project-settings.md).

## Rust

| Setting | Default |
| --- | --- |
| `languages.rust.enabled` | `true`. rust-analyzer runs the project's build scripts and macros |
| `languages.rust.path` | `""`: the one found |
| `languages.rust.checkOnSave` | `true` |
| `languages.rust.checkCommand` | `check`, `clippy` |
| `languages.rust.allFeatures` | `false` |

`rustfmt`, listed with the programs, [formats](formatting.md) the code without the server.

## PHP

| Setting | Default |
| --- | --- |
| `languages.php.enabled` | `true` |
| `languages.php.arrayKeys` | `true`. [Infer array keys](php-arrays.md) works independently of the server |
| `languages.php.path` | `""`: Intelephense, or else phpactor |
| `languages.php.container` | `""`: found by itself |
| `languages.php.version` | `""`: the one of the container. Such as `8.3.0`; only Intelephense reads it |

One server is enough; the other one then says **Not needed**.

### PHP in Docker

Without PHP on the computer, Brisa uses a running container: first one that mounts the project, then one whose Compose file is in it, then one that mounts a part. It asks those for `php --version`. `languages.php.container` names another, in your settings or in the project's `brisa.json`.

- Composer tasks run there with `docker exec`, in the same folder when the container mounts it, as the container's own user.
- Intelephense learns the PHP version from it. The server itself runs on the computer with Node, so it needs no PHP: `npm install -g intelephense`. Restart it if the container started later.
- phpactor is a PHP program and is not started in a container.

Code: `app/core/src/php.rs`, `app/client/php/container.ts`.

## Rules

Changing a server setting restarts that language's servers. **Infer array keys** takes effect on the next request without a restart. A `path` has to be whole (`~/` works) and cannot come from a project's `brisa.json`, so opening somebody's project does not choose what runs.

Code: `app/core/src/languages.rs` (finding), `app/client/languages/languages.ts` (what each page says), `app/client/settings/LanguagePanel.tsx`.

## Lua

| Setting | Default |
| --- | --- |
| `languages.lua.enabled` | `true` |
| `languages.lua.path` | `""`: the `lua-language-server` found |
