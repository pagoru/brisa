# Temporary projects

A throwaway project to try code without picking a folder. Files can import each other as in any project.

## Open one

- Cmd+Shift+N, or File > New Temp Project (macOS).
- The project menu in the title bar, or the start screen.
- `brisa --temp` opens one in a new window.

It starts with `main.ts` open and a `start` task, so Shift+F10 runs it with Deno. Add files from the terminal.

## What "temporary" means

- It opens in its own project tab, with a dashed outline and italic name. The title bar marks it **Temporary**. Nothing asks you to save.
- It is a real folder (Deno needs real paths) under the app cache, in `brisa-temp/`.
- It is not added to recent projects and does not reopen.
- It is **deleted when you close its tab or quit**. Folders left by a crash are deleted on the next start.

## Keep it

**Save as Project…** in the title bar asks for a new folder and moves the files, open editors and card layout there. Terminals restart in the new folder. A folder that already has files is refused.
