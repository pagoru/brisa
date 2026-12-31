# Project card

The funnel button shows [only the filtered folder](files-filter.md).

## Ignored files

What git ignores is listed dimmed in olive, with everything inside an ignored folder. Ignored build and dependency folders, and all they hold, are also tinted orange. Outside a git repository nothing counts as ignored.

The eye button on the card's tab bar hides or shows them for this project, saved in `.brisa/workspace.json`. Projects without a choice follow the `files.showIgnored` [setting](settings.md), on by default.

`git status` reports an ignored folder as one entry, without reading inside it, and the tree lists a folder only when expanded. [Search](search.md) and the [Changes and Log cards](git.md) leave ignored files out.

## The opened file

The file of the editor in front has an accent bar and tint in the tree, apart from the selection, hover and [git colors](git.md).

With "Always select opened file" (`files.selectOpened`, on by default), changing the editor also opens the folders to the file, selects it and scrolls it into view.

The crosshair button on the Project card's tab bar does the same on demand, also with the setting off. So do Option+F1 and the "Select Opened File" [action](search.md), which bring the card back if it was closed.

An ignored file is listed while it is the selected one this way, even with ignored files hidden. A file outside the project has no row.

## Keyboard

Cmd/Ctrl+1 shows the card and focuses its tree; clicking a row does too. As in IntelliJ:

- Up, Down, Home and End move the selection between the rows shown. Shift+Up and Shift+Down extend it.
- Right opens a folder, then goes to its first child. Left closes it, or goes to the parent folder.
- Enter opens the file in the editor, and opens or closes a folder.

These keys need the focus in the tree: with only the pointer over it, the editor keeps them. Code: `plugins/brisa/project/src/treeKeys.ts`.

## Moving files

Drag a file or folder onto a folder in the Project card to move it. Click, Cmd/Ctrl+click and Shift+click select several; drag any of them to move all. A folder takes what is selected inside it along.

- The folder under the pointer is outlined in the accent color. Dropping on a file moves into its folder; dropping on empty space moves to the project folder.
- A closed folder opens after 700 ms of hovering. Escape cancels the drag.
- Red means refused: a folder cannot go into itself, and a drop into the current folder does nothing.
- A name that is taken asks to Replace (the old one goes to the Trash), Keep both (`name copy.ext`), Skip or Cancel, with "Do this for all conflicts". A folder that meets a folder of the same name merges, asking per file.
- More than 200 files asks first.
- Tracked files move with `git mv`. Open tabs, saved views and open folders follow.
- A toast offers Undo; Cmd/Ctrl+Z in the tree does the same, one move at a time. Replaced files are not restored.

## Context menu

Right-click any row, or empty space (acts on the project folder), in the Project card:

- New File and New Folder: type the name in a row inside the folder (next to a file's parent). Files open after creation.
- New Request File: opens the [HTTP Requests card](http-requests.md) to name a `.http` file in that folder.
- Rename (Shift+F6), Move to Trash (asks first; also Delete or Cmd+Backspace on the selection, several items at once; with the pointer over the tree).
- [Cut, Copy, Paste](file-clipboard.md).
- Duplicate: name the copy in a row under the original. Left as it is, it becomes `name copy.ext`.
- Open in Preview, on HTML files: see [preview.md](preview.md#html-files-of-the-project).
- [Reload from Disk](files-reload.md).
- Copy Path, Copy Relative Path, Reveal in File Manager. The two copy items are also in the menu of an editor tab; a file outside the project has only Copy Path.

## Performance

A file change (from a task, a build) is one refresh: each open folder lists itself again, and a folder whose listing and git status did not change draws no rows. Only workflow file rows follow the workflow runs.
