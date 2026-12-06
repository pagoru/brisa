# Project overview

A lightweight, fast desktop IDE meant to replace JetBrains WebStorm for daily web development, with first-class Deno support.

**Status:** early build. The first shell runs on macOS: see [development.md](development.md).

**Working name:** Brisa (Spanish for sea breeze), for now. See [plan/names.md](plan/names.md).

**Stack:** Rust + Tauri 2, web UI, CodeMirror 6 editor. See [plan/decisions.md](plan/decisions.md).

**License:** MIT (private repo for now).

## In one paragraph

Open a folder, edit code, run `deno.json` tasks and `package.json` scripts with one click, use an integrated terminal, and preview the running web app (for example a React dev server) in a panel next to the editor. Each project pins its Deno and Node versions, so nothing runs on the wrong version. It should look like WebStorm's Darcula theme with the "Islands" layout, start in well under a second, and use a fraction of WebStorm's memory.

## Where to read next

- [vision/](vision/README.md): goals, features, look and feel, platforms
- [plan/](plan/README.md): stack options, roadmap, names, open questions
