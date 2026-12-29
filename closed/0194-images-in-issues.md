---
id: "0194"
type: feature
status: done
priority: p2
area: other
summary: Add images to issues in the Issues card
assignee: "Claude"
resolution: "PR #419"
created: 2026-12-29
---

## Description

The Brisa tab of the Issues card can only write text. Screenshots and mockups must be addable to an issue and seen in it.

## Steps to reproduce

n/a

## Expected

An image can be picked, pasted or dropped while writing or editing an issue. It is stored on the `issues` branch and shows in the issue.

## Actual

n/a

## Environment

- Brisa version / commit: n/a
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Add an image to a new or existing issue by pasting a screenshot with Ctrl+V.
- [x] The image shows in the card and on GitHub.
- [x] Docs updated.

## Notes

Stored as `images/<hash>-<name>.<ext>`, linked as `../images/...`. Changes the branch's "no binaries" rule for images.
