# Open questions (part 2)

Continued from [open-questions.md](open-questions.md).

## Terminal and running

- **Q15. Shell.** Default shell per OS (zsh/bash/PowerShell), or something specific?
- **Q16. Run panel vs terminal.** Should tasks run in their own run panel (like WebStorm) or as terminal tabs?
- **Q17. Env files.** Load `.env` files automatically for tasks?

## Web preview

- **Q18. Preview needs.** Just view and reload, or also DevTools, device sizes, and console output in the IDE?
- **Q19. Engine consistency.** Is it fine that the preview uses the OS web engine (Safari engine on macOS, Edge WebView2 on Windows, WebKitGTK on Linux), or should it be Chromium everywhere (heavier)?

## Debugging and git

- **Q20. Debugger.** How important is breakpoint debugging for Deno/Node/browser? First release or later?
- **Q21. Git.** Which git features do you use in WebStorm daily (commit, diff, branches, rebase, blame, conflict resolver)?

## Look, settings and extensions

- **Q22. Themes.** Only Darcula Islands at first, or also a light theme? Import VS Code themes later?
- **Q23. Settings format.** TOML or JSON for settings, keymap and themes?
- **Q24. Extensions.** Needed at all? If yes, which language (Wasm, TS/JS run by Deno, Rust)?
- **Q25. Must-have WebStorm features.** Which WebStorm features would make you go back to WebStorm if missing?

## Platforms and process

- **Q26. Main OS.** Which OS do you use most, so it gets tested first?
- **Q27. iPhone.** For later: edit-only, or connect to a remote machine to run tasks and the terminal?
- **Q28. Distribution.** How should it install: GitHub releases, Homebrew, winget, AUR/Flatpak?
- **Q29. Telemetry.** None at all, right?
