---
id: "0093"
type: bug
status: in-progress
priority: p1
area: preview
summary: The Web Preview page sometimes stays at its old size, stretched, after a view switch changes the card's width
assignee: "agent"
resolution: ""
created: 2026-12-22
---

## Description

Two views show the Preview card at different widths, with the size "Fill". Switching between them sometimes leaves the page at the width of the other view, with its picture stretched over the card. It stays so until the card changes size again.

## Steps to reproduce

1. Save a view with only the Web Preview, and one with the editor beside it.
2. Open a web page in the preview, size "Fill".
3. Switch between the two views several times.

## Expected

The page takes the new width and is laid out again.

## Actual

Sometimes the page keeps the old width and its picture is stretched.

Cause: Chrome sets a page back to the size it had when `Page.captureScreenshot` started, once the screenshot is taken. A size set in the first ~20 ms of one is lost. After a view switch the sharp screenshot and the new size fall at almost the same moment.

## Environment

- Brisa version / commit: 733a724
- OS and version: Fedora Linux; the cause is in Chrome (seen in 159), so any system
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] After every switch the page's `innerWidth` is the width of the card.
- [ ] A picture of the old size is never stretched over the card.
- [ ] View switches are as fast as before (issue 0084).
- [ ] Docs updated.

## Notes

Code: `app/client/cards/ChromeScreen.tsx`, `app/client/preview/cdp.ts`.
