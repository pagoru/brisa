# Platforms

## Now: desktop

- **Linux** (x86_64, arm64): Wayland and X11.
- **macOS** (Apple Silicon first, Intel if cheap to keep).
- **Windows** (x86_64, arm64 later).

One codebase for all three. Platform-specific code stays in a thin layer (window, web view, PTY, file watching).

## Later: iPhone

Out of scope for now, to be discussed. Things to keep in mind so the door stays open:

- iOS does not allow running arbitrary processes, so tasks, terminal and the LSP would need a remote machine (SSH, a small server agent, or a cloud workspace).
- A shared core (editor buffer, project model, theme) that does not depend on desktop-only APIs makes a later iOS client easier.
- The stack choice affects this. See [../plan/stack-options.md](../plan/stack-options.md).
