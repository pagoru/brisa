---
id: "0063"
type: feature
status: done
priority: p2
area: git
summary: Show changed files in the Changes card as a folder tree with folder checkboxes, so whole folders can be committed or restored
assignee: "claude"
resolution: "PR #308"
created: 2026-12-19
---

## Description

The Changes card lists files flat. Show them as a collapsible folder tree. Folders get tri-state checkboxes so a whole folder can be selected, then committed, and a folder-level menu can stage, unstage or restore everything under it.

## Steps to reproduce

1. n/a

## Expected

Folder tree, folder checkboxes (all/some/none), folder context menu, fold state saved per project, setting `git.changesTree` (default on) for the old flat list.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Tree with tri-state folder checkboxes; single files and hunks work as before.
- [x] Folder menu: Select All, Deselect All, Stage, Unstage, Restore….
- [x] Fold state saved per project; setting for flat list.
- [x] Docs updated (docs/git-changes-tree.md).

## Notes

Branch feat/0063-changes-folder-tree.
