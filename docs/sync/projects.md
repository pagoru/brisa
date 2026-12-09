# Shared projects

The list of your projects follows you between computers, through the same repository as [settings sync](README.md). Nothing to turn on: it works while Settings > Sync is on.

## What is shared

One entry per project that has a **GitHub origin**, in `projects.json` next to `settings.json`:

```json
{ "github.com/pagoru/brisa": { "name": "brisa" } }
```

Only the repository (any HTTPS or SSH address becomes the same key) and its name. Never a folder path, open files, layout or [views](../views.md).

## How it works

- Opening a project with a GitHub origin adds it to the list. Projects with no origin, other hosts and [temporary projects](../temp-projects.md) are not added. A project you open before adding origin joins the list the next time it is opened.
- Which folder holds a project on this computer is found from the origin of the folders in your history. Nothing about it is stored.
- **Settings > Sync > Shared projects** lists them: **Open** where the folder is known, **Clone here…** where it is not, and **×** to take the project off every computer (folders and repository stay).
- The welcome screen shows what this computer is missing under "On your other computers". Clone here opens [New Project](../new-project.md) on the GitHub tab with the repository chosen; you pick the folder.

## In the project menu

Shared projects are drawn in the accent color with a cloud icon: in **Open** and **Recent**, and on the project badge in the header (accent ring). Shared projects this computer does not have yet are listed under **Shared, not on this computer**; choosing one opens [New Project](../new-project.md) to clone it.

## Merging

Same as settings, per repository: a change on one side wins; on both, the newer wins. Adding on two computers keeps both. Removing wins over an unchanged entry. No conflict notes. A file that is not a JSON object makes the list wait with a status message.

## Open questions

- Removing a project from the list while another computer still has it open re-adds it there on the next open.
- Cloning uses HTTPS (`gh auth setup-git`, or a credential helper), also when you use SSH elsewhere.
- Starring or ordering projects is not shared.

## Code

`app/client/sync/projects.ts` (key, merge, tests), `shared.ts` (store), `SharedProjects.tsx` (lists), `TitleBar.tsx` (project menu marks). `sync.rs` carries a second file through the same clone: `sync_fetch` and `sync_apply` take the file name.
