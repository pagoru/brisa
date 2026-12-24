# The catalog

What Brisa is today, cut into 36 plugins. The id is the one for `requires`; the panels are the ones for [`panels.change`](api/panels-change.md) and `panels.open`.

## Panels

| Id | Name | Panels | Needs |
| --- | --- | --- | --- |
| `project` | Project | `project` |  |
| `editor` | Editor | `editor` |  |
| `terminal` | Terminal | `terminal` |  |
| `tasks` | Tasks | `tasks` | `terminal` |
| `changes` | Changes | `changes` | `git` |
| `log` | Log | `log`, `log-history` | `git` |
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

## Parts of panels

| Id | Name | Needs |
| --- | --- | --- |
| `mysql` | MySQL | `database` |
| `sqlite` | SQLite | `database` |
| `deno-krv` | Deno KRV | `database` |
| `deno-kv` | Deno KV | `database` |
| `workflows` | GitHub Workflows | `terminal` |
| `markdown` | Markdown | `editor` |
| `archives` | Zip and Tar | `project` |

## Languages

| Id | Name | Needs |
| --- | --- | --- |
| `typescript` | TypeScript | `editor` |
| `rust` | Rust | `editor` |
| `php` | PHP | `editor` |
| `lua` | Lua | `editor` |
| `prettier` | Prettier | `editor` |
| `css-classes` | CSS Classes | `editor` |
| `packages` | Packages | `editor` |

## Used everywhere

| Id | Name | Needs |
| --- | --- | --- |
| `git` | Git |  |
| `github` | GitHub |  |
| `sync` | Settings Sync | `git` |
| `discord` | Discord |  |

## The core

Never a plugin: the window, cards and views, the rail, commands and Search Everywhere, Settings, files, Background Tasks, updates and Plugins.

A plugin that others need shows them before it is turned off, and they go with it.
