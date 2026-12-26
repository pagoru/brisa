---
id: "0191"
type: feature
status: in-progress
priority: p1
area: other
summary: Manage a RustFS server in the S3 Buckets panel, and say why when a server cannot be managed or a bucket cannot be made
assignee: claude
resolution: ""
created: 2026-12-26
---

## Description

A connection to RustFS shows "No buckets yet." and nothing else. RustFS has MinIO's admin API, with small differences: `accountinfo` says `account_name` where MinIO says `AccountName`. So `me` in `admin.rs` fails with "This server is not MinIO.", the panel drops that error, and the Server row (0149) never shows. Making a bucket is only in the Add menu, and is missing there without a word when the connection is read only.

## Steps to reproduce

1. Start RustFS and connect to it in S3 Buckets with the keys of its admin.
2. Open the connection.

## Expected

- The Server row shows, and buckets, users, groups, access keys and permissions can be managed as on MinIO. What RustFS does not have is not offered.
- "No buckets yet." has a New Bucket button, or says why none can be made.
- When the server cannot be managed, the panel says why: other keys, or another kind of server.

## Actual

Only "No buckets yet.".

## Environment

- Brisa version / commit: 853db3b
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The tests of the admin pass on a real RustFS server and still pass on MinIO.
- [ ] The three points above work in the app on RustFS, MinIO and Garage.
- [ ] Docs updated.

## Notes

Follows 0149. Tested with RustFS 1.1.0.
