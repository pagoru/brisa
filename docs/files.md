# Project card

## Ignored files

What git ignores is listed dimmed in olive, with everything inside an ignored folder. Ignored build and dependency folders, and all they hold, are also tinted orange. Outside a git repository nothing counts as ignored.

The eye button on the card's tab bar hides or shows them for this project, saved in `.brisa/workspace.json`. Projects without a choice follow the `files.showIgnored` [setting](settings.md), on by default.

`git status` reports an ignored folder as one entry, without reading inside it, and the tree lists a folder only when expanded. [Search](search.md) and the [Changes and Log cards](git.md) leave ignored files out.

## The opened file

The file of the editor in front has an accent bar and tint in the tree, apart from the selection, hover and [git colors](git.md).

With "Always select opened file" (`files.selectOpened`, on by default), changing the editor also opens the folders to the file, selects it and scrolls it into view.

The crosshair button on the Project card's tab bar does the same on demand, also with the setting off. So do Option+F1 and the "Select Opened File" [action](search.md), which bring the card back if it was closed.

An ignored file is listed while it is the selected one this way, even with ignored files hidden. A file outside the project has no row.

## Context menu

Right-click any row, or empty space (acts on the project folder), in the Project card:

- New File and New Folder: type the name in a row inside the folder (next to a file's parent). Files open after creation.
- Rename (Shift+F6), Move to Trash (asks first), Duplicate (`name copy.ext`).
- Copy Path, Copy Relative Path, Reveal in File Manager.
