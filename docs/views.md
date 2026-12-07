# Views

A view is a saved arrangement of cards. Views sit in the [title bar](window.md).

| To | Do |
| --- | --- |
| Save the current layout | The button at the end of the views. Give a name, an icon and a scope |
| Show a view | Click it |
| Reset the shown view to its saved layout | The ↺ button, or right-click it |
| Keep a card in place in every view | Right-click its tab: **Pin Across Views** (📌) |
| Change it | Right-click: **Update to Current Layout**, **Edit…** or **Delete…** |

## Scope

- **Only this project:** kept in `<project>/.brisa/workspace.json`.
- **All projects:** kept in `views.json`, in the same folder as [`settings.json`](settings.md).

Views stay on this computer. [Settings sync](sync/README.md) does not carry them.

## Pinned cards

A pinned card goes back against the side of the window it is on, at its current size, whatever the view says. Cards in the middle of the window move to the nearest side.

## What a view keeps

The view itself keeps where each kind of card goes and its size, not file names, so it works in any project.

Each project also remembers how you left every view: its cards, open files, tabs and sizes. Switching back brings that back. This stays on this computer, in `.brisa/workspace.json`.

Shown for the first time in a project, or reset, a view:

- Moves open editors and terminals into place.
- Opens or closes the Project, Tasks, Git and Settings cards to match.
- Adds an empty editor or a new terminal where the view has one and none is open.

Terminals and an open [Web Preview](preview.md) are never closed by switching: they keep running, as tabs behind the main content where a view has no place for them.

On a narrow window only the view in front shows its name.

Code: `app/client/views/`.
