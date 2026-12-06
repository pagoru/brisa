# Open questions (part 1)

Answer inline or in the project chat. Answers get moved into the matching doc. Part 2: [open-questions-2.md](open-questions-2.md).

## Core decisions

- **Q1. Stack.** Rust + GPUI (native, fastest), Tauri 2 (web UI, quickest to build), another Rust toolkit, or fork Zed? See [stack-options.md](stack-options.md).
- **Q2. Name.** Any favorite from [names.md](names.md), or other ideas?
- **Q3. License.** MIT, Apache-2.0, dual MIT/Apache, GPL, or private/closed for now?
- **Q4. Audience.** Only for you, or meant to be published for others later? This changes how much polish, docs and packaging matter.

## Editor

- **Q5. Editor engine.** Write our own (Rust rope + tree-sitter) or reuse one (CodeMirror 6 / Monaco if Tauri; Zed's editor if GPUI fork)?
- **Q6. Keymap.** Copy WebStorm's default keymap as closely as possible? Which shortcuts do you use most?
- **Q7. Vim mode.** Needed?
- **Q8. Languages.** Beyond TS/TSX/JS/JSON/CSS/HTML/Markdown, which ones matter (Rust, SQL, YAML, Docker, shell, others)?
- **Q9. Formatting and linting.** Use `deno fmt` / `deno lint` for Deno and Prettier/ESLint/Biome for Node? Format on save by default?
- **Q10. AI features.** Any AI completion or chat inside the IDE, now or later?

## Deno and Node

- **Q11. Runtime versions.** Use whatever `deno`/`node` is on PATH, or manage versions (like WebStorm's interpreter setting)?
- **Q12. Package managers.** Which ones do you use for Node projects: npm, pnpm, yarn, bun?
- **Q13. Monorepos.** Do your projects use Deno workspaces or npm/pnpm workspaces?
- **Q14. Tests.** Should the IDE detect and run tests (`deno test`, Vitest, Jest) with a test tree, or is running them as tasks enough at first?
