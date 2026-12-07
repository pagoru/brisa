# Project config and toolchain pinning

Each project pins its runtime versions so that nothing started from the IDE uses the global Deno or Node.

Pinning Deno, Node, TypeScript and Prettier is built: see [toolchain.md](../toolchain.md). Still planned: version ranges, `packageManager`, `env`, `envFiles`, `preview`, and detecting pins in projects without the file.

## File

`brisa.json` at the project root (follows the working name). JSONC allowed. Committed to git so the whole team gets the same versions.

```jsonc
{
  "$schema": "https://<project-site>/schema/brisa.v1.json",
  "toolchain": {
    "deno": "2.5.4",         // exact or semver range ("2.5", "^2.5.0")
    "node": "22.11.0",
    "packageManager": "pnpm@9.12.0", // npm, pnpm or yarn, with version
    "typescript": "5.9.3"    // used by the TS language server
  },
  "env": {                   // extra env vars for terminals and tasks
    "NODE_ENV": "development"
  },
  "envFiles": [".env"],      // loaded in order, later files win
  "preview": {
    "url": "http://localhost:5173" // default preview URL
  }
}
```

Only `toolchain` is required. Other sections can be added later (run configurations, LSP settings).

A `settings` section is already read: it overrides the user [settings](../settings.md) for the project.

## How pinning works

1. The IDE downloads each pinned version automatically, once, into its own cache (for example `~/.cache/brisa/toolchains/deno/2.5.4/`). Official release archives from deno.com and nodejs.org, checksums verified.
2. When the IDE starts **anything** for that project (terminal, task, script, LSP, formatter, git hooks), it builds the environment:
   - prepends the pinned `deno` and `node` bin folders to `PATH`,
   - sets `DENO_DIR` / npm cache paths only if configured,
   - adds `env` and `envFiles`.
3. Global installs are never used for a project that has the file. If a version is missing and cannot be downloaded, the action fails with a clear message instead of falling back.
4. For the package manager, use Corepack-style shims (or download the pinned binary) so `pnpm`, `yarn` and `npm` match the pin.
5. Status bar shows the active versions; clicking opens the file.

## Projects without the file

- Read existing pins if present: `.nvmrc`, `.node-version`, `.tool-versions` (asdf/mise), `package.json` `engines` / `packageManager`.
- Offer to create `brisa.json` from what was detected.
- Otherwise use the global versions and show a warning badge.

## Nested projects

Monorepos can have one `brisa.json` at the root and override it in subfolders. The closest file to the working directory wins.

## Open points

See Q-CFG in [open-questions.md](open-questions.md).
