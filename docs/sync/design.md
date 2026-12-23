# Sync design

## What syncs

`settings.json`, from an allow list, and `projects.json`, the [shared project list](projects.md). The [color schemes](../color-schemes.md) you write travel as one file, `schemes.json`, with the text of each by name: the newer change of a scheme wins, and on the first connection two that share a name are both kept. Global [views](../views.md) you mark “Sync Between Computers” travel as `views-synced.json`; views of one project and the other global ones never do. [S3 connections](../s3-connections.md) of every project travel as `s3.json`, with their keys only if you chose that, encrypted.

Never synced:

- `settings.local.json`: this computer only (below).
- `sync.json`: the repository address and whether sync is on.
- `settings.schema.json`: generated.
- Anything per project: `brisa.json`, `.brisa/`, open files, project history, terminals.
- Secrets. Brisa has no secret settings. As a safety net, nothing is pushed while the file holds something shaped like a token or private key.

## This computer only

`settings.local.json` sits beside `settings.json`, with the same keys, for fonts, sizes and (later) paths that differ per machine. Precedence, later wins: defaults, `settings.json`, `settings.local.json`, the project's `brisa.json`.

In the Settings card, "Only this computer" on an option gives this machine its own value; turning it off goes back to the one in `settings.json`. A future setting that holds a path or runs a program must be marked local-only in the schema.

## The repository

A repository used for nothing else, **private** by default: settings and comments can reveal paths, project names and habits. A public one is allowed after a warning.

Settings > Sync takes any Git address (HTTPS or SSH). With the GitHub CLI installed it can also create `<you>/brisa-settings` as private, and warns when a repository is public. Other hosts cannot be checked, so the card says so.

## Sign-in

Brisa runs the system `git`, so the existing credential helper, `gh auth setup-git` or SSH key is used. Brisa stores no tokens, refuses addresses with a password in them and never prompts: when sign-in fails, the status shows git's message.

## On disk

```
~/.config/brisa/
  settings.json         synced
  settings.local.json   this computer
  projects.json         synced: shared project list
  schemes/              synced: your color schemes
  sync.json             { "enabled": true, "repository": "..." }
  sync/repo.git/        Brisa's own bare clone
```

The clone is separate, so `settings.json` stays where it is (also when it is a symlink into your dotfiles). Turning sync off keeps every file.
