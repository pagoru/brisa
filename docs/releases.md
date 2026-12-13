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

To try a pull request, install the CI build of its commit: **Settings > Updates > Install a commit** with a short or full hash, or `brisa --install <hash>`. It needs `gh`. Builds come from **Actions > Canary > Run workflow** with the hash in `commit` (or `gh workflow run canary.yml -f commit=<hash>`), about 15 minutes, published as the `build-<hash>` prerelease. The newest 10 are kept. With no build for the hash, the update log says so and shows that command. Automatic updates later move back to the channel's newest version.

## Limits

- Nothing is signed with a developer certificate. macOS `.dmg` and Windows downloads show a warning; `install.sh` clears it on macOS.
- Linux and Windows are built but untested.
- Actions minutes of a private repository are limited, and macOS counts ten times.
