# Plugins

Built so far: [turning things off](turning-off.md). The rest is a design: [issue 0154](https://github.com/pagoru/brisa/blob/issues/open/0154-plugin-api.md). Every panel becomes a plugin, anyone can write more of them in TypeScript or Rust, and people install only what they use.

## Start here

- [turning-off.md](turning-off.md): Settings > Plugins, what works today
- [first-screen.md](first-screen.md): what to begin with, offers over files, and what a project asks for. Works today
- [overview.md](overview.md): how it works
- [first-typescript.md](first-typescript.md): a plugin in TypeScript, step by step
- [first-rust.md](first-rust.md): a plugin in Rust, step by step
- [both.md](both.md): one plugin with both languages
- [changing.md](changing.md): the ways to change what is there

## Reference

- [api/](api/README.md): the whole API, in both languages
- [panels/](panels/README.md): what each official panel adds to it
- [manifest.md](manifest.md): `plugin.json`
- [permissions.md](permissions.md): what a plugin may do, and what that protects
- [rules.md](rules.md): speed and look

## Making and sharing

- [develop.md](develop.md): run from a folder, log, tests, commands
- [publish.md](publish.md): into the official repository
- [versions.md](versions.md): versions of the API and of plugins

## Brisa itself

- [light.md](light.md): sets of plugins, and what a project asks for
- [catalog.md](catalog.md): which plugin each panel becomes
- [plan.md](plan.md): the steps to get there
- [moving.md](moving.md): how a panel becomes a plugin
