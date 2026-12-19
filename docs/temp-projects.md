# Temporary projects

A throwaway project to try code without picking a folder. Files can import each other as in any project.

## Open one

- Cmd+Shift+N, or File > New Project… (macOS): the dialog opens on the New tab with **Temporary** checked.
- **New Project…** in the project menu, the start screen or Search Everywhere; there is no separate temp button.
- `brisa --temp` opens a new window that asks for it.

The New Project dialog opens on its New tab to choose a [language template](project-templates.md) or Empty. The template's entry file (`main.ts` for Deno, `src/main.rs` for Rust, and so on) opens, and Empty opens nothing. The Deno one has a `start` task, so Shift+F10 runs it. Add files from the terminal.

## What "temporary" means

- The header marks it **Temporary**, and the project menu lists it under Temporary. Nothing asks you to save.
- It is a real folder (Deno needs real paths) under the app cache, in `brisa-temp/`.
- It is not added to recent projects and does not reopen.
- It is **deleted when you close it or quit**. Folders left by a crash are deleted on the next start.

## Keep it

**Save as Project…** in the title bar asks for a new folder and moves the files, open editors and card layout there. Terminals restart in the new folder. A folder that already has files is refused.
