---
id: "0018"
type: feature
status: done
priority: p3
area: preview
summary: Open an HTML file in the Web Preview from its menu
assignee: "cout970"
resolution: "PR #277"
created: 2026-12-18
---

## Description

Looking at a plain HTML file needs a server started by hand, because the Web Preview only opens `http` and `https` addresses.

## Steps to reproduce

n/a

## Expected

- Right-click on an `.html` or `.htm` file in the Project card has **Open in Preview**. Search actions has it for the file being edited.
- It opens in the Web Preview card, adding the card if needed.
- Relative links, styles, scripts and images work, and so do paths from the root (`/css/site.css`).
- Saving the page, or a file it loads, reloads it.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] A page with relative and root paths, a module script and an image shows correctly.
- [ ] Files are served from Brisa on the loopback address only, at a free port, and only while a preview uses them.
- [ ] Nothing outside the project can be read, also through `..` or links; `.env` files and `.git` are never served.
- [ ] Other websites cannot read the files: requests with a foreign `Host` or `Origin` are refused.
- [ ] Projects with the preview turned off do not offer it.
- [ ] Tests; docs/preview.md and docs/files.md updated.

## Notes

Menu: `app/client/cards/FilesCard.tsx`. Preview: `app/client/cards/PreviewCard.tsx`, `showPreview` in `app/client/project.ts`. `file://` is not enough: module scripts and root paths fail there.
