---
id: "0065"
type: feature
status: in-progress
priority: p2
area: other
summary: Mark global views with an icon, keep them the same in every project, and sync them between computers
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Views with scope "All projects" already live in `views.json` (`app/client/views/store.ts`) and show in every project, but nothing marks them, and there is no way to change scope from the menu. Views are also excluded from Settings sync (`docs/views.md`). Wanted: a visible global marker, scope toggle in the context menu, same-name rules, and optional sync between computers through the existing Settings sync repository.

Mock (approved before code): project files `views-sync/index.html` and `mock.png`.

## Steps to reproduce

n/a

## Expected

- Global views show a globe on their tab; synced ones a cloud (replaces the globe). Cloud states: up to date, syncing (arc turns), offline, conflict. Markers stay visible on a narrow window.
- Context menu: **Make Global (All Projects)…** / **Make Local to This Project…**, **Sync Between Computers** (checked; disabled until global). Update to Current Layout on a global view updates every project and every open window.
- Edit dialog: scope radios plus a "Sync between computers" checkbox (only with All projects).
- Same name: Make Global asks Keep both (rename) or Replace the global one. A project view shadows a global view of the same name in that project only.
- Settings > Sync gets a Views section: Sync views switch, default-for-new setting, per-view state list with Stop syncing, and conflict notes (Use other / Keep this one) like settings conflicts.
- Synced views are stored in `views.json` in the sync repository; offline edits are queued; newest wins unless both changed, then the user chooses.

## Actual

No marker, no scope toggle in the menu, views never sync.

## Environment

- Brisa version / commit: master
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Marker and states as in the mock.
- [ ] Scope toggle and clash dialogs work; all windows refresh on change.
- [ ] Views merge with tests in `app/client/sync/merge.test.ts` style.
- [ ] Docs updated (`docs/views.md`, `docs/sync/`), files under 4 KB.

## Notes

Open design questions are in the thread: transport (Git repo vs synced folder), whether project views can sync, default for new global views, same-name behavior. Related: settings sync docs.
