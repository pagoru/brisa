# Views

A view is a saved arrangement of cards. Views sit in the [title bar](window.md).

| To | Do |
| --- | --- |
| Save the current layout | The button at the end of the views. Give a name, an icon and a scope |
| Show a view | Click it |
| Reset all cards to the default layout | The layout-grid button beside the save button. It asks first: open files close and running terminals stop |
| Reset the shown view to its saved layout | The ↺ button, or right-click it |
| Always show a view the same way | The pin button, or right-click it: **Pin Layout** |
| Change it | Right-click: **Update to Current Layout**, **Edit…** or **Delete…** |

## Scope

- **Only this project:** kept in `<project>/.brisa/workspace.json`.
- **All projects:** kept in `views.json`, in the same folder as [`settings.json`](settings.md).

Views stay on this computer. [Settings sync](sync/README.md) does not carry them.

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

The Project, Tasks, Changes, Log, Statistics, Problems and HTTP cards are kept too. A view with no place for one parks it, mounted and hidden, so coming back shows it at once with its data, scroll and open items, with no reload or empty state. Closing a card still closes it.

On a narrow window only the view in front shows its name.

Sizes are shares of the window, so cards scale with it.

Switching is kept cheap: dockview's `theme` and tab menu props are memoized (a new object each render relaid out every card), and editors wait for the loaded layout before restoring scroll and focus.

Slow switches: turn on `debug.viewTiming` (Settings, Debug) to see, after each switch, the handler time, two-frame time, long tasks, card count and GPU in a file that opens as a tab.

Code: `app/client/views/`.
