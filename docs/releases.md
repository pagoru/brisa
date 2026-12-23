# Releases

`.github/workflows/release.yml` builds installers on GitHub Actions.

## Make a release

First set the same version in `package.json`, `app/core/Cargo.toml`, `Cargo.lock` and `app/core/tauri.conf.json`, and merge that. Then push a tag on `master`:

```sh
git tag v1.1.0 origin/master && git push origin v1.1.0
```

or run **Actions > Release > Run workflow** on a branch and give the tag. Without a tag the run only builds, and keeps the files for 7 days. The tag becomes the app's version. All files are published together once the three builds pass, with generated notes you can rewrite with `gh release edit`.

| System | For the `brisa` command | App only |
| --- | --- | --- |
| macOS (Apple Silicon only) | `brisa-macos.tar.gz` | `.dmg` |
| Linux x64 | `brisa-linux-x64.tar.gz` (AppImage) | `.deb` |
| Windows x64 | `brisa-windows-x64.zip` | `-setup.exe` |

The macOS build needs a free Apple Silicon machine on GitHub. If none picks it up in 15 minutes the job fails: use **Re-run failed jobs** later.

## Install from a release

Unpack the file in an empty folder, then:

- macOS, Linux: `sh install.sh`
- Windows: close Brisa, then `powershell -ExecutionPolicy Bypass -File install.ps1`

A `.dmg` installs the app alone; it [updates itself](install.md#updates). `install.sh` installs the app and the `brisa` command (on Linux also an applications menu entry), and sets `update.channel` to `stable` if there is no `settings.json` yet. Updates need `git` with access to the repository. The repository is private, so also sign in with [`gh`](https://cli.github.com).

## Channels

| `update.channel` | macOS, Linux | Windows |
| --- | --- | --- |
| `stable` | Downloads the files of the highest `v*` release | The same; installed on a later start with no window open |
| `canary` | Downloads the CI build of the latest `master` (the `canary` prerelease from `.github/workflows/canary.yml`); until it is ready, builds it on this computer (needs Deno and Rust) | Does not update |

## Install any commit

To try a pull request, install any commit by its short or full hash: **Settings > Updates > Install a commit**, or `brisa --install <hash>`. Only a commit on a branch or a release of the repository is installed, not one of a fork or of a deleted branch. Brisa fetches all branches into its own clone under `~/.cache/brisa/source` (your checkouts are not touched), checks out the commit, builds it on this computer (needs Deno and Rust) and replaces the installed app. Problems, such as an unknown hash or a failed build, are in the update log. Automatic updates later move back to the channel's newest version.

## Limits

- Nothing is signed with a developer certificate. macOS `.dmg` and Windows downloads show a warning; `install.sh` clears it on macOS. [Permissions on macOS](mac-permissions.md) survive updates anyway.
- Linux and Windows are built but untested.
- Actions minutes of a private repository are limited, and macOS counts ten times.
