# Publishing

Published plugins live in the official repository, [pagoru/brisa](https://github.com/pagoru/brisa), in `plugins/<id>/`: the source, not a built file. What people install is built from there by GitHub, never on someone's computer.

## The first time

1. Write a `README.md` that says what it does, and a `CHANGELOG.md` with `## 1.0.0` and what is in it.
2. Plugin Tools > **Publish…**. It says what is missing, or asks once more.
3. Brisa makes a fork, puts the plugin on a branch of it and opens a pull request, with the account of the GitHub CLI (`gh`). What was built, `node_modules` and files that begin with a dot stay on your computer.
4. The checks run, someone reviews it, and it is merged.
5. Minutes later it is in Settings > Plugins > Browse for everyone, with your GitHub name.

An update is the same with a higher `version` and an entry for it in `CHANGELOG.md`, which is what people read.

## Checks

`node app/plugins.mjs check [id]` runs them, in the repository:

- `plugin.json` is right, and the id is not one of Brisa's.
- The TypeScript has no errors, only imports what Brisa has, and the Rust builds.
- `README.md`, `CHANGELOG.md`, `OWNERS` and `core/Cargo.lock` are there, and nothing that is built.
- At most 2 MB of source.
- A change has a new version.

## Review

The reviewer reads the source, above all of TypeScript, for the reason in [permissions.md](permissions.md):

- It does what it says, and nothing leaves the computer that people were not told about.
- It asks for the permissions that it uses, and no more.
- The code can be read: nothing minified, nothing downloaded to be run.

## Whose it is

`plugins/<id>/OWNERS` lists GitHub names, the first one being who shows in Browse. Changes by others need the yes of one of them, and the checks say so on the pull request.

## Where it ends up

The workflow `plugins.yml` packs each new version once it is on master, and adds it to the release `plugins`: a zip with the source and the built Rust, and `index.json` with its checksum. The Rust of each plugin is built on a machine of its own, which gives only `core.wasm`: the rest of the zip is as in the repository. Brisa reads that list every six hours while it is open, checks the checksum and keeps the files in its data folder. No other server is involved.

A plugin that turns out to be harmful is named in `plugins/harmful.json`, with why: Brisa stops it at its next look and says so.

## Updates and uninstalling

An update that asks for more, changes more or needs another plugin says so first, and never comes by itself. Uninstalling forgets what people agreed to. What the plugin kept stays, unless they pick **Uninstall With Its Data**: the data goes to the trash and the passwords are deleted. A plugin of the same name from somewhere else never gets them.

## From other places

Settings > Plugins > Browse > **From Address…** takes the address of a Git repository with one plugin in it, for private ones of a team. Nobody reviewed those, so Brisa says that first, and then what the plugin asks for. If it has a part in Rust, `core.wasm` has to be in the repository: building someone else's crate would run their code outside the sandbox. It is `target/brisa/<id>.wasm` of your plugins folder. `brisa.json` can name an address too: see [light.md](light.md).
