# Views

A view is a saved arrangement of cards. Views sit in the [title bar](window.md).

| To | Do |
| --- | --- |
| Save the current layout | The button at the end of the views. Give a name, an icon and a scope |
| Show a view | Click it |
| Change it | Right-click: **Update to Current Layout**, **Edit…** or **Delete…** |

## Scope

- **Only this project:** kept in `<project>/.brisa/workspace.json`.
- **All projects:** kept in `views.json`, in the same folder as [`settings.json`](settings.md).

## What a view keeps

Where each kind of card goes and its size, not which files or terminals are open. Showing a view:

- Moves open editors and terminals into place. They are never closed, and terminals keep running. If the view has no place for them, they stay as tabs.
- Opens or closes the Project, Tasks, Git and Settings cards to match.
- Adds an empty editor or a new terminal where the view has one and none is open.

On a narrow window only the view in front shows its name.

Code: `app/client/views/`. Settings sync does not include views yet.
