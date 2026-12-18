---
id: "0009"
type: feature
status: done
priority: p3
area: other
summary: Show and control Docker and Compose containers
assignee: "cout970"
resolution: "PR #268"
created: 2026-12-17
---

## Description

A card listing the project's Docker Compose services and running containers, with status and start, stop, restart and logs.

## Steps to reproduce

n/a

## Expected

When docker-compose.yml / compose.yaml exists, the card lists its services with state (running, exited, health). Buttons: up, stop, restart per service and for all; logs open in a terminal card. Optional list of all local containers.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Works with `docker compose` v2.
- [ ] Docker missing or stopped: explains how to fix, like docs/workflows.md.
- [ ] Status refreshes without blocking the UI.
- [ ] Docs added.

## Notes

Pull request: #268. Close this when it merges.
