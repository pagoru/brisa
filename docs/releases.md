# Releases

`.github/workflows/release.yml` builds installers on GitHub Actions.

## Make a release

Either push a tag:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

or run **Actions > Release > Run workflow** on a branch and give the tag. Without a tag the run only builds, and keeps the files for 7 days. The tag becomes the app's version. All files are published together once the three builds pass.

| System | For the `brisa` command | App only |
| --- | --- | --- |
| macOS (Apple Silicon and Intel) | `brisa-macos.tar.gz` | `.dmg` |
| Linux x64 | `brisa-linux-x64.tar.gz` (AppImage) | `.deb` |
| Windows x64 | `brisa-windows-x64.zip` | `-setup.exe` |

The macOS build runs on GitHub's Intel Mac (`macos-15-intel`) and makes the app for both processors. The Apple Silicon machines were often all busy, failing the run after 15 minutes.

## Install from a release

Unpack the file in an empty folder, then:

- macOS, Linux: `sh install.sh`
- Windows: close Brisa, then `powershell -ExecutionPolicy Bypass -File install.ps1`

This installs the app and the `brisa` command, and sets `update.channel` to `stable` if there is no `settings.json` yet. Updates need `git` with access to the repository. The repository is private, so also sign in with [`gh`](https://cli.github.com).

## Channels

| `update.channel` | macOS, Linux | Windows |
| --- | --- | --- |
| `stable` | Downloads the files of the highest `v*` release | The same; installed on a later start with no window open |
| `canary` | Builds the latest `master` (needs Deno and Rust) | Does not update |

## Limits

- Nothing is signed with a developer certificate. macOS `.dmg` and Windows downloads show a warning; `install.sh` clears it on macOS.
- Linux and Windows are built but untested.
- Actions minutes of a private repository are limited, and macOS counts ten times.
