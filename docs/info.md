# Project overview

A lightweight, fast desktop IDE meant to replace JetBrains WebStorm for daily web development, with first-class Deno support.

**Status:** early build. The first shell runs on macOS: see [development.md](development.md).

**Name:** Brisa (Spanish for sea breeze), the official name. See [plan/names.md](plan/names.md).

**Development:** designed by humans, developed by agents, with no human intervention in development. See [agents.md](agents.md).

**Stack:** Rust + Tauri 2, web UI, CodeMirror 6 editor. See [plan/decisions.md](plan/decisions.md).

**License:** AGPL-3.0 for the app, CC BY-SA 4.0 for docs and logo. See [license.md](license.md).

## In one paragraph

Open a folder, edit code, run `deno.json` tasks and `package.json` scripts with one click, use an integrated terminal, and preview the running web app (for example a React dev server) in a panel next to the editor. Each project pins its Deno and Node versions, so nothing runs on the wrong version. It should look like WebStorm's Darcula theme with the "Islands" layout, start in well under a second, and use a fraction of WebStorm's memory.

## Where to read next

- [vision/](vision/README.md): goals, features, look and feel, platforms
- [plan/](plan/README.md): stack options, roadmap, names, open questions
