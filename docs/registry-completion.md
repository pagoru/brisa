# Package completion (@std and JSR)

In a Deno project, a name that is not imported yet is also looked for in the Deno standard library and on [JSR](https://jsr.io): on Ctrl+Space, and, by default, when typing stops for about half a second on a word of three letters or more (`registry.trigger`: `typing` or `manual`).

## Use

1. Type a name of at least two letters, such as `parseArgs`, and press Ctrl+Space.
2. While it searches, the footer of the popup shows a spinner for each registry (`@std`, `JSR`), then how many each found, or that it failed (with no popup yet, the same shows in a small box above the cursor). A name the language service would import by itself is searched for too: the import is never taken unseen. A name from the file or one the project already imports is not searched.
3. After what the project already offers, two headings follow, marked with a ⌕: **Search: Deno standard library (jsr.io)** first, then **Search: JSR packages (jsr.io)**. Each row shows the import path at the right, and the background task says it is searching jsr.io.
4. Selecting a row opens a preview card beside the list, and nothing is written yet: package, scope, GitHub repo, version, update date, description, runtimes it supports, score, how the name is declared with its doc comment, and the exact line and the config file it goes to.
5. Enter adds it: the `imports` of the nearest `deno.json` (or `deno.jsonc`) at or above the open file gets `"@std/cli": "jsr:@std/cli@^1.0.9"` (the rest of the file stays as it was), and `import { parseArgs } from "@std/cli";` goes after the last import. A name the file already imports is not added twice. A name exported from a sub-path imports from it (`@std/cli/parse-args`).

If no `deno.json` governs the file, no search rows are offered.

Rows for files in Brisa's cache of remote types (`.brisa/types/remote/`) are hidden from the normal list, and import paths show without leading `../` and with package names for `node_modules`.

## How it finds names

The standard library is read once and kept for 24 hours (`registry/std-index.json` in Brisa's cache folder): every `@std` package's exports, found from its `_meta.json` and source files, following `export *`. Each registry is asked on its own (`registry_search` takes `std` or `jsr`), which is how each gets its own progress. Other packages come from a JSR search by name and description, then their exports are read the same way and only packages that really export the name are listed. Answers for a word are kept for 24 hours too. A name that no package's name or description matches is not found outside `@std`.

Offline or failing lookups show as one failed background task and leave the rest of the list as it is.

## Privacy and setting

`registry.enabled` (Settings > Editor, on by default) turns it off. Requests go only to `api.jsr.io` and `jsr.io`, and carry only the typed word. Set `registry.trigger` to `manual` to send a word only on Ctrl+Space. No telemetry. Not used in web (browser or Node) files.

## Later

npm packages (`npm:` in `deno.json`, `package.json` for Node projects) and crates for Rust projects, on the same row and card.

## Code

`app/core/src/registry.rs` (requests, cache, `deno.json` edit), `registry_scan.rs` (export scan, import placement, with tests), `app/client/editor/registry.ts` and `registry.css` (source and card).
