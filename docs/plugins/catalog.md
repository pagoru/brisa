# The catalog

What Brisa is today, cut into 40 plugins. The id is the one for `requires`; the panels are the ones for [`panels.change`](api/panels-change.md) and `panels.open`.

## Essentials

What every set starts with. They are plugins like the rest and can be turned off or removed.

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `project` | Project | `project` |  |
| `editor` | Editor | `editor` |  |
| `terminal` | Terminal | `terminal` |  |
| `git` | Git |  |  |
| `changes` | Changes | `changes` | `git` |
| `log` | Log | `log`, `log-history` | `git` |

## Panels

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `tasks` | Tasks | `tasks` | `terminal` |
| `issues` | Issues | `issues` | `git`, `github` |
| `preview` | Web Preview | `preview`, `devtools` |  |
| `problems` | Problems | `problems` |  |
| `todo` | TODO | `todo` |  |
| `stats` | Statistics | `stats` |  |
| `usage` | System Usage | `usage` |  |
| `http` | HTTP Requests | `http`, `http-response` |  |
| `docker` | Docker | `docker` |  |
| `database` | Database | `database`, `database-table`, `database-query` |  |
| `s3` | S3 Buckets | `s3` |  |
| `ai` | AI Completion | `ai` | `editor` |
| `chat` | Chat | `chat` | `github` |

## Window

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `views` | Views |  |  |
| `search` | Search Everywhere |  |  |
| `background` | Background Tasks |  |  |
| `plugin-tools` | Plugin Tools | `plugin-tools` |  |

## Panel parts

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `mysql` | MySQL |  | `database` |
| `sqlite` | SQLite |  | `database` |
| `deno-krv` | Deno KRV |  | `database` |
| `deno-kv` | Deno KV |  | `database` |
| `workflows` | GitHub Workflows |  | `terminal` |
| `markdown` | Markdown |  | `editor` |
| `archives` | Zip and Tar |  | `project` |

## Languages

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `typescript` | TypeScript |  | `editor` |
| `rust` | Rust |  | `editor` |
| `php` | PHP |  | `editor` |
| `lua` | Lua |  | `editor` |
| `prettier` | Prettier |  | `editor` |
| `css-classes` | CSS Classes |  | `editor` |
| `packages` | Packages |  | `editor` |

## Services

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `github` | GitHub |  |  |
| `sync` | Settings Sync |  | `git` |
| `discord` | Discord |  |  |

## The header

Each part of it comes from a plugin, and goes with it: the branch from `git`, the open file from `project`, the saved views from `views`, the task and its run button from `tasks`, the bars from `usage`, the search from `search`.

## The core

What stays with every plugin off: the window with its cards and rail, the project switcher, commands and keys, and Settings with Plugins and updates in it.

A plugin that others need shows them before it is turned off, and they go with it.
