# The plan

21 pull requests in five stages. Each one works on its own, has its issue, tests and docs, and leaves Brisa as usable as before. How a panel is moved is in [moving.md](moving.md).

## A. Everything can be turned off

What the window shows comes from a list that plugins fill, in place of fixed lists in `Workspace.tsx`, `railEntries.tsx` and Settings. The panels stay where they are in the code, so a lighter Brisa comes first.

1. That list, and Settings > Plugins with a switch for each official plugin. Done: [turning-off.md](turning-off.md).
2. The rail as a plugin, at the right, the left or the bottom. The parts of the header, Appearance, Keymap and Storage. Done: [rail.md](../rail.md), and TypeScript, Prettier, CSS Classes, Markdown, Zip and Tar, GitHub Workflows, GitHub and Settings Sync too.
3. The first screen with its sets, the offers over files, and what `brisa.json` asks for. Done: [first-screen.md](first-screen.md).

## B. Plugins in TypeScript

4. The host: the plugins folder, `plugin.json`, start, stop, permissions, and running as you type. Panels, commands, settings, storage and dialogs.
5. Plugin Tools with log and console, the [API panel](develop.md#the-api-panel), New Plugin, and the folder as a project.
6. Files, the editor, Git, slots, menus, themes, hooks, and changing other panels.
7. The types in `@brisa/api`, `brisa plugin` in the terminal, and tests of plugins.

## C. The official ones use the same API

Their code moves to `plugins/`, which is the real test of the API. Edit works on each from then on.

8. TODO, Statistics, Docker
9. System Usage, HTTP Requests, Discord, AI Completion
10. Git, Changes, Log
11. Issues, GitHub, Chat, Settings Sync
12. Database with its kinds, S3 Buckets
13. Tasks, Problems, Web Preview, Views, Search Everywhere, Background Tasks and the rest of the window
14. The languages, Prettier, Markdown, Packages
15. Terminal, Project, Editor

## D. Plugins in Rust

16. WebAssembly in Brisa, the crate `brisa-api`, building with `cargo` at each save.
17. Panels drawn from Rust, and the two halves of one plugin talking, with their calls in Plugin Tools.
18. The rest of the API in Rust.

## E. Sharing

19. The index of the official repository, Browse, installing and updating.
20. Checks of the repository, and Publish.
21. Plugins from any Git address, with the warning, and permissions of plugins by others.

## Known before starting

- **The window only runs its own code.** Its security policy (`default-src 'self'`) refuses a script from anywhere else, so plugins are served by Brisa from an address of their own, added to the policy. Code from the network stays refused, and so does `eval`.
- **One React.** Plugins get the React and CodeMirror of Brisa, never a copy, or hooks and editor extensions break.
- **Database is the largest move**: 13,000 lines, more than all the panels of 8, 9 and 11 together. It may become two pull requests.
- **Typing stays fast.** The [typing harness](../editor-typing.md) runs before and after 6, 14 and 15.
- **The API is version `"0"`** until 15 is done, so that it can still change.
