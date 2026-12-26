---
id: "0186"
type: feature
status: in-progress
priority: p2
area: editor
summary: Import paths complete through tsconfig paths, baseUrl and the subpaths of a library
assignee: "claude"
resolution: ""
created: 2026-12-26
---

## Description

Inside the quotes of an import, Brisa only completes relative paths, `deno.json` aliases and the names of packages. Paths that start from a `tsconfig.json` (`paths`, `baseUrl`) and what a library exposes under its name list nothing.

## Steps to reproduce

n/a

## Expected

- `import("modules/setup/components/steps/s3/|")` and `import data from 'modules/setup/|'` list the folders and files there, however the project maps `modules/`.
- `import x from "library/|"` lists the subpaths the library exposes (`exports` of its `package.json`, or of a JSR package).

## Actual

n/a

## Environment

- Brisa version / commit: 89b7749
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] `paths` and `baseUrl` of the nearest `tsconfig.json`, with what it extends or references.
- [ ] `exports` of npm packages, patterns included, and of JSR packages. Nothing that they keep private.
- [ ] `imports` (`#name`) of the project's own `package.json`.
- [ ] A picked file is written the way the project can import it: with or without its extension.
- [ ] Typing never searches online: only packages that the config names, or that are installed, are looked at.
- [ ] Docs updated.

## Notes

Extends docs/import-paths.md.
