# Views

A view is a saved arrangement of cards. Views sit in the [title bar](window.md).

| To | Do |
| --- | --- |
| Save the current layout | The **+** button at the end of the views. Give a name and an icon |
| Show a view | Click it |
| Reset all cards to the default layout | The layout-grid button beside the save button. It asks first: open files close and running terminals stop |
| Reset the shown view to its saved layout | The ↺ button, or right-click it |
| Manage every view | The cog at the end of the bar opens Settings > Views |
| Anything else about one view | Right-click it |

The right-click menu has: **Reset to Saved Layout**, **Pin Layout**, **Update to Current Layout**, **Rename / Change Icon…**, **Make Global (All Projects)…** or **Make Local to This Project…**, **Sync Between Computers**, **Manage Views in Settings…** and **Delete…**.

The icon choice has two groups: layouts (columns, rows, grid, sidebars) and subjects (code, git, database, bug…). Point at one for its name. Icons are in `viewIconGroups` in `app/client/icons.tsx`; a view saves the icon's key, so never rename one.

## Scope

- **This project:** kept in `<project>/.brisa/workspace.json`.
- **All projects (global):** kept in `views.json`, in the same folder as [`settings.json`](settings.md). Change one in any project and it changes in every project and open window.
- **Synced:** a global view can also follow you between computers. It moves to `views-synced.json`, which [settings sync](sync/README.md) carries. Needs sync on; setting `viewBar.syncNew` makes new global views start synced.

Settings > Views lists all of them with a scope switch, a sync switch and its state (this computer only, up to date, syncing, offline, changed on two computers), and Delete. While a view syncs, a gray spinner turns beside its state; once it is up to date, a blue cloud takes its place.

The **+** button saves in the scope of `viewBar.saveAs` (default: this project).

A view of this project hides a global view with the same name in that project. Making a view global when the name exists asks: keep both (this one is renamed “name (this project)”) or replace the global one.

## Synced views

One entry per view id. A view changed on one computer is taken by the others. Changed on two: the newer change wins, and Settings > Views lists it under “Changed on two computers” with **Use the other one**. A view deleted on one computer is deleted on all. Offline changes are sent later. Code: `app/client/sync/views.ts`.

## Pinned views

Pinning the shown view saves the layout on screen. From then on, coming back to it always shows that arrangement and those sizes, however you left it. The files that were open in it are kept. **Update to Current Layout** changes what is pinned.

## What a view keeps

The view itself keeps where each kind of card goes and its size, not file names, so it works in any project.

Each project also remembers how you left every view: its cards, open files, tabs and sizes. Switching back brings that back, unless the view is pinned. This stays on this computer, in `.brisa/workspace.json`.

Shown for the first time in a project, reset, or pinned, a view:

- Moves open editors and terminals into place.
- Opens or closes the Project, Tasks, Changes and Log cards to match.
- Adds an empty editor or a new terminal where the view has one and none is open.

Terminals and an open [Web Preview](preview.md) are never closed by switching: they keep running, as tabs behind the main content where a view has no place for them.

The Project, Tasks, Changes, Log, Statistics, Problems, HTTP and HTTP Requests cards are kept too. A view with no place for one parks it, mounted and hidden, so coming back shows it at once with its data, scroll and open items, with no reload or empty state. Closing a card still closes it.

On a narrow window only the view in front shows its name.

Sizes are shares of the window, so cards scale with it.

How switching is kept fast, and how to measure a slow one: [views-speed.md](views-speed.md).

Code: `app/client/views/`.
