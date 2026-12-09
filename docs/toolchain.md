# Toolchain pinning

`brisa.json` at the project root pins the versions a project runs with. Commit it.

```jsonc
{
  "toolchain": {
    "deno": "2.9.6",
    "node": "22.11.0",
    "typescript": "5.9.3",
    "prettier": "3.6.2"
  }
}
```

Every entry is optional and must be an exact version. Comments and trailing commas are allowed. A `brisa.json` in a subfolder overrides single entries for what runs there; files are read up to the repository root.

## What uses the pins

- Terminals and tasks: `deno`, `node`, `npm`, `npx`, `tsc` and `prettier` are the pinned ones. zsh, bash, fish and PowerShell put them first again after your startup files, so nvm or Homebrew do not win.
- The TypeScript service: runs on the pinned Deno and TypeScript (6 or older).
- Git hooks run by the Changes and Log cards.

A tool that is not pinned stays the global one. A project without the file is untouched.

## Downloads

Missing versions download when the project or a terminal opens, from deno.com, nodejs.org and the npm registry, checked against the published checksums. They are kept in `~/.cache/brisa/toolchains/<tool>/<version>/` (Windows: `%LOCALAPPDATA%\BrisaCommand\toolchains`). Delete a folder to download it again.

The title bar shows the pinned versions.

## When a pin cannot be used

The global version is never used instead. If a download fails, or the version is not exact, the command prints why and exits with an error. A `brisa.json` that cannot be parsed blocks `deno` and `node`.

Open terminals keep the versions they started with: open a new one after changing the file.

## For code that starts processes

In `app/core/src/toolchain/`:

- `apply(&mut command, cwd)` gives a `std::process::Command` the pinned `PATH`.
- `installed(cwd, Tool::Prettier)` returns the version and folder (the npm package is in `package/`).
- `toolchain_prepare` (UI: `prepareToolchain`) downloads what is missing. The two above never download.

Windows and Linux are untested.
