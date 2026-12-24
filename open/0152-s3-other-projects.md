---
id: "0152"
type: bug
status: in-progress
priority: p1
area: other
summary: S3 connections from a project's .env do not show in other projects until a button is pressed
assignee: claude
resolution: ""
created: 2026-12-24
---

## Description

After 0151, a connection set up from `.env` before stays in its project until **Use Everywhere** is pressed there, which also asks for a password. Other projects show an empty panel with no hint. Connections live in Brisa, so every project should have them by itself.

## Steps to reproduce

1. With a connection from `.env` in one project, made before 0151, open another project.
2. Open S3 Buckets.

## Expected

The connection is there and opens, without a click or a password. The password is only for other computers.

## Actual

"Nothing here yet."

## Environment

- Brisa version / commit: 4685b80
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Every project on the computer has the connection, with the keys read from the `.env` that it is from.
- [ ] It can be changed and removed from any project, and two projects with the same keys do not show it twice.
- [ ] One click and a password still take it to other computers.
- [ ] Docs updated.

## Notes

Follows 0151.
