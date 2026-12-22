# Goals

## Why

WebStorm is powerful but heavy: slow startup, high memory use, and many features that are never used. This project keeps the parts used every day and drops the rest.

## Goals

1. **Fast.** Cold start under 500 ms, typing latency under one frame, low idle CPU.
2. **Light.** Idle memory well below WebStorm (target under 300 MB with a medium project open).
3. **Low boilerplate.** Small codebase, few dependencies, few layers. Prefer one language end to end.
4. **Deno first.** `deno.json` / `deno.jsonc` is the main project format. `package.json` is supported too.
5. **Familiar.** Looks and feels like WebStorm (Darcula, Islands layout, similar shortcuts) so switching is painless.
6. **Cross platform.** Linux, macOS and Windows from the same codebase.

## Non-goals (for now)

- iPhone app (planned later, see [platforms.md](platforms.md)).
- Extensions or plugins of any kind.
- Debugger (maybe later, optional).
- AI integration and Vim mode.
- Themes other than Darcula Islands.
- Languages outside the web stack (Java, Python, etc.) as first-class targets.
- UML-style tooling. (Database tools and an HTTP client were here too, and were added later.)
- Re-implementing type checking or refactoring engines: use language servers instead.

## Success criteria

The IDE is "done enough" when it can replace WebStorm for a full day of work on a Deno project and a React project without opening WebStorm.
