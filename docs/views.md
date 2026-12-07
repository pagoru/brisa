# Views

A view is a saved arrangement of cards. Views sit in the [title bar](window.md).

| To | Do |
| --- | --- |
| Save the current layout | The button at the end of the views. Give a name, an icon and a scope |
| Show a view | Click it. Click the shown one again to reset it |
| Change it | Right-click: **Update to Current Layout**, **Edit…** or **Delete…** |

## Scope

- **Only this project:** kept in `<project>/.brisa/workspace.json`.
- **All projects:** kept as `views.<id>` entries in [`settings.json`](settings.md), so [settings sync](sync/README.md) carries them to other computers. An older `views.json` is moved there once.

## What a view keeps

The view itself keeps where each kind of card goes and its size, not file names, so it works in any project and on any computer.

Each project also remembers how you left every view: its cards, open files, tabs and sizes. Switching back brings that back. This stays on this computer, in `.brisa/workspace.json`.

Shown for the first time in a project, or reset, a view:

- Moves open editors and terminals into place.
- Opens or closes the Project, Tasks, Git and Settings cards to match.
- Adds an empty editor or a new terminal where the view has one and none is open.

Terminals and an open [Web Preview](preview.md) are never closed by switching: they keep running, as tabs behind the main content where a view has no place for them.

On a narrow window only the view in front shows its name.

Code: `app/client/views/`.
