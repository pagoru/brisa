---
id: "0071"
type: bug
status: in-progress
priority: p1
area: editor
summary: Pasting text in an editor with the pointer over the file tree pastes the copied file instead
assignee: claude
resolution: ""
created: 2026-12-20
---

## Description

The file tree handles Cmd/Ctrl+C, X, V, Z and Delete globally while the pointer is over it. With the focus in an editor, copying and pasting text also copied the selected file as a new file.

## Steps to reproduce

1. Select a file in the tree, leave the pointer over the tree.
2. Click in an editor, copy text and paste it.

## Expected

Only the text is copied and pasted.

## Actual

The selected file is copied as a new file.

## Environment

Brisa, any OS.
