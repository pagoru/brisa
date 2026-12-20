---
id: "0070"
type: bug
status: in-progress
priority: p1
area: editor
summary: The background problems check starts seconds after each save while still working; it must wait for a longer rest
assignee: claude
resolution: ""
created: 2026-12-20
---

## Description

Saving a file refreshes the type service and starts "Checking problems" about 2 s later, even though the user keeps working. Checks interrupt work again and again.

## Steps to reproduce

1. Open a project, edit and save a file every few seconds.
2. "Checking problems" runs after each save.

## Expected

The scan waits for a rest (setting, default 90 s); each save restarts the wait. Open editors still check as you type.

## Actual

The scan starts 2 s after the refresh.

## Environment

n/a
