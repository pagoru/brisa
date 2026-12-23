---
id: "0147"
type: feature
status: in-progress
priority: p1
area: other
summary: S3 buckets in a panel of their own, with files, versions, share links, folder sync and connections that follow you between projects and computers
assignee: claude
resolution: ""
created: 2026-12-23
---

## Description

Look at and change object storage from Brisa: Amazon S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2, MinIO and any server that speaks S3. A mock was approved first: https://claude.ai/artifact/LzJu8AHfAvpSTSUi6MbNR5

A connection works in every project, or only in one, and can sync to the user's other computers with its keys encrypted. Managing a whole MinIO server (users, access keys, permissions) is a second pull request.

## Steps to reproduce

n/a

## Expected

- A rail button and a card: connections and buckets at the left, and Files, Sync and Bucket tabs.
- Browse, search, preview, edit, upload, download, move, copy, rename, delete and restore files. Links to share one or to let somebody upload.
- Sync sends a project folder to a bucket, with what differs shown first.
- Bucket settings: public, CORS, old versions, deleting by age, unfinished uploads.
- Keys from `.env`, an AWS profile, or typed and kept in the keychain or encrypted. Never in the project or readable in the sync repository.

## Actual

n/a

## Environment

- Brisa version / commit: master e747e98
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Everything above works against a real S3 server in tests.
- [ ] A connection made in one project shows in another, and on another computer after a settings sync.
- [ ] Production starts read only, and nothing is changed there.
- [ ] Docs updated.

## Notes

The second part, a whole MinIO server, gets its own issue.
