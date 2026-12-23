# Trust this project?

A project's own Git settings can name programs for Git to run. The first time such a project opens, Brisa lists those settings and asks. Issue 0138.

- Until the answer is **Trust**, Git is off in the project: no colors, branches, Changes, Log or fetch. Files, the editor, tasks and terminals work.
- **Not Now** (or Escape) lasts until the project opens again. The Changes, Log and Git History cards have a **Trust This Project…** button meanwhile.
- Projects without such settings never ask, and neither do the ones Brisa creates or clones.

## What it looks at

The project's settings (`git config`, scopes `local` and `worktree`), files they include, and its submodules. Never the user's or the system's settings.

| Asks | Does not ask |
| --- | --- |
| `filter.*` commands | The ones Git LFS writes itself |
| `merge.*.driver`, `hook.*.command` | `core.hooksPath`: hooks such as Husky's run on what you do, never on background reads |
| `core.sshCommand`, `core.askPass`, `core.gitProxy`, `core.alternateRefsCommand` | `core.fsmonitor`: Brisa turns it off |
| `credential.*.helper` with a command or a path | Helpers by name, such as `store` or `osxkeychain` |
| `gpg.*program`, `gpg.ssh.defaultKeyCommand` | Signing itself |
| `remote.*.uploadpack`, `receivepack`, `vcs`; `protocol.*.allow` | Remote addresses |
| `submodule.*.update` with a command, `sequence.editor`, `gc.recentObjectsHook` | `diff.*` commands: Brisa does not use them |
| `lfs.customtransfer.*.path`, `lfs.extension.*`, `includeIf.*` | Plain `include`: the settings inside are looked at |

The list is `names_program` in `app/core/src/git/trust.rs`. A new way for Git to run a program goes there.

## The answer

Kept in `trusted.json` in the settings folder (`~/.config/brisa`), not in the project and not synced. It covers the repository, its worktrees and exactly the settings that were shown: when one changes, Brisa asks again. Delete the file to be asked about everything.

## In the code

- Every Git command of a project goes through `command()` in `git/run.rs`, which calls `trust::check` first. Only the check itself uses `unchecked()`.
- The project is looked at once, and again when `.git/config` or `config.worktree` changes. With an `include` it is looked at before every command. A nested repository that becomes a submodule while the project is open is looked at the next time.
- `app/client/trust/` has the question. It looks again on every `brisa:fs` and when the window gets the focus, which costs a few file times.

It covers Git only. Language servers and tasks run the project's own code as before.
