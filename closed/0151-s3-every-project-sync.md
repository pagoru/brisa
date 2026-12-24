---
id: "0151"
type: feature
status: done
priority: p1
area: other
summary: S3 connections from a project's .env work in every project and on every computer, with their keys encrypted by a password
assignee: claude
resolution: "PR #385"
created: 2026-12-24
---

## Description

Connections live in Brisa, not in one project. Those with typed keys already show everywhere, and their keys can travel with settings sync, encrypted with a password (0147). Those set up from `.env` do not: they stay in that project, since the keys are read from its file. The encrypted option is also hard to find.

## Steps to reproduce

n/a

## Expected

- A connection from `.env` can show in every project. Its keys are copied into Brisa, encrypted with a password that the user chooses.
- On another computer with settings sync, the same password opens them.
- That is what a new connection does unless something else is chosen. Storage on this computer stays with its project.
- Connections that were set up before move with one click, with their id and folders.
- When settings sync is off, the panel says so and leads to it.

## Actual

n/a

## Environment

- Brisa version / commit: 2ddc087
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Works between two computers on a real MinIO server.
- [x] Keys are never readable in the synced file.
- [x] A project with the same keys in `.env` is not offered them again; other keys of the same server are.
- [x] Docs updated.

## Notes

Follows 0147.
