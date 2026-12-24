# Only the filtered folder

Right click a folder in the Project card and pick **Filter from Here** to limit [searches and tasks](search.md) to it. The funnel button, first on the card's tab bar, then shows just that folder in the tree. It is in the accent color while on, and disabled while no folder is filtered.

- The first row is the folder, with its path from the project. What is inside starts at the left edge, as the project's top level does, and has no filter tint.
- New File, New Folder, Copy Path, Reveal in File Manager, pasting and dropping on empty space act on that folder. The menu there also has **Show the Whole Project** and **Clear Folder Filter**.
- [Select Opened File](files.md#the-opened-file) goes back to the whole project when the file is outside the folder. Changing the editor does not.
- What was selected outside the folder is no longer selected.
- The choice is kept per project, in the app's local storage beside the filter. Clearing the filter ends it. Filtering another folder shows that one.
- Renaming or moving the folder, or one around it, in Brisa keeps the filter on it. If the folder is gone, the whole project is back.
- A zip opened as a project has no tab bar for the button: right click its filtered folder and pick **Show Only This Folder**.

## The header

With a filter on, wherever it was set and also with the whole project shown, the [window header](window.md) shows the path of a file inside the folder from that folder: `checkout/steps/Address.tsx` instead of `apps/web/src/checkout/steps/Address.tsx`. A file outside keeps its path from the project. Hovering gives the full path.

Code: `shownPath` in `app/client/project.ts`, `useOnlyFolder` in `app/client/find/folder.ts`, `plugins/brisa/project/src/FilesCard.tsx`, and the button in `app/client/Workspace.tsx`.
