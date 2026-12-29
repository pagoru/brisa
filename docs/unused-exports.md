# Unused code

In TypeScript and JavaScript a name that nothing uses is gray and has a yellow warning.

- **Local names, imports, parameters:** reported by TypeScript itself.
- **Exports:** a name a file declares and exports, when nothing in the project uses it. Importing or re-exporting it does not count, as in Find Usages ([symbols.md](symbols.md)).

## Not marked

- Entry points: what `package.json` or `deno.json` names in `main`, `module`, `exports`, `types`, `bin` or `browser`.
- `*.d.ts`, `*.config.*` and `*.stories.*` files.
- In `routes/`, `pages/` and `islands/` folders and in files such as `page.tsx` or `layout.tsx`: the default export and names a framework reads, such as `handler` or `GET`.
- Projects with Vue, Svelte or Astro, whose files TypeScript does not read.
- Unnamed default exports, such as `export default {}`.

## Limits

- A use only through a string, such as `module[name]`, is not seen.
- The mark is checked again after an edit and when the editor gets focus. A new file that uses the name counts after the next rescan.
- The Problems card lists it for open files only: the background scan does not check exports, as they depend on every other file.

## Setting

Settings > Languages > TypeScript > Warn on unused exports (`languages.typescript.unusedExports`, on by default).

## How

After a file's check the editor sends `unused` to the background type service, so typing never waits for it. Answers are kept by the [usages cache](usages-cache.md).

Code: `app/core/types/unusedExports.ts`; marks in `app/client/editor/typescript.ts` and `unusedDim.ts`. Test: `app/client/editor/unusedExports.test.ts`.
