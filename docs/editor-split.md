# Split view

Right-click an editor tab and pick **Split** to show the same file in two editors side by side, each about half the width of the card. It is useful for large files: read one part on the left while you write on the right, with both sides on screen at once. Choosing **Unsplit** returns to a single editor.

## How the two panes work

The left pane is the editor that owns the file: it keeps the save pipeline, the buffer, the language services and the undo history. The right pane is an editable mirror with none of its own. Every edit typed in the right pane goes to the left one as the user's own edit, so there is a single undo history and a single save. The left pane pushes its text back to the right one after every change, including reloads from disk, so the two panes can never disagree about what the file holds.

The item is only offered for text files. Markdown, `.http` requests, archives and images (except SVG) have no second editor to show, so their tab menu has no Split.