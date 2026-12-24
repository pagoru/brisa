---
id: "0149"
type: feature
status: done
priority: p1
area: other
summary: Manage a whole MinIO server in the S3 Buckets panel, with users, groups, access keys and permissions told in plain words
assignee: claude
resolution: "PR #383"
created: 2026-12-23
---

## Description

With the login of a MinIO admin, a connection of the S3 Buckets panel (0147) also manages the server: what its web console does, without leaving Brisa. A mock was approved first: https://claude.ai/artifact/LzJu8AHfAvpSTSUi6MbNR5

## Steps to reproduce

n/a

## Expected

- A Server row under the connection when its keys are of an admin.
- Users, groups, access keys and permissions can be made, changed and removed. Each permission is told in plain words.
- "Give Access" makes a key or a user for an app or a person: which buckets, and what it may do. The secret shows once and can go to `.env`.
- The state of the server and its drives, room per bucket with limits, requests as they come, and its settings.

## Actual

n/a

## Environment

- Brisa version / commit: 0338104 (branch of 0147)
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Everything above works on a real MinIO server in tests.
- [x] A read only connection changes nothing on the server.
- [x] Docs updated.

## Notes

Needs 0147 first.
