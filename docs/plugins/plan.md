# The plan

All of it is in one pull request, 394, of [issue 0154](https://github.com/pagoru/brisa/blob/issues/open/0154-plugin-api.md).

| Stage | What | State |
| --- | --- | --- |
| A | Everything can be turned off: [the switches](turning-off.md), the rail on any side, the [first screen](first-screen.md) and the offers over files | Done |
| B | Plugins in TypeScript: the [host](host.md), [Plugin Tools and the API panel](develop.md), files, editor, Git, slots, menus, themes, hooks, changing panels | Done |
| C | What the [official panels offer](panels/README.md) to plugins | Done. Their own code stays where it is: [moving.md](moving.md) |
| D | Plugins in Rust: WebAssembly, the crate, panels drawn from Rust, both halves together | Done: [host-rust.md](host-rust.md) |
| E | Sharing: Browse, installing, updating, [Publish](publish.md), checks, plugins from an address | Done |

## Not there yet

- Moving the panels of Brisa to the API, and Edit on them.
- A command `brisa plugin` for the terminal, and a made-up Brisa for tests of plugins.
- New kinds of databases by plugins, and an API for AI Completion.
- Turning a plugin off in one project only.
- Settings sync that installs plugins on the other computer.
