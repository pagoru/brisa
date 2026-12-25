---
id: "0172"
type: bug
status: done
priority: p2
area: settings
summary: Installing, updating and removing plugins leaves gaps
assignee: "Claude"
resolution: "PR #402"
created: 2026-12-25
---

## Description

Updating a plugin does not get or show what its new version requires. Uninstalling keeps its data, passwords and what was agreed to, also for a later plugin with the same name. The list of harmful plugins is only looked at when Brisa starts. The workflow builds all plugins in one job.

## Steps to reproduce

1. Install a plugin and uninstall it.
2. Install it again.

## Expected

It asks again and starts empty. Updates bring what they need. A harmful plugin stops the same day.

## Actual

See above.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] An update installs what it requires, and says so before.
- [x] Uninstalling forgets what was agreed to, data and passwords.
- [x] The list is looked at while Brisa is open.
- [x] Each plugin is built apart from the others, and a change by someone who is not an owner is told.
- [x] Docs updated.

## Notes


