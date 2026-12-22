# Change markers in the gutter

Like WebStorm, the editor shows what changed since git HEAD in a thin strip right of the line numbers:

- Green bar: added lines.
- Blue bar: modified lines.
- Gray tick: lines removed here (on the line after them, or under the last line).

Rest the pointer on a marker to see what changed: the old lines and the new ones, the lines that are gone, or how many are new. **Rollback** puts the old lines back, in one undo step.

The popup stays open while the pointer is on it or on its way to it (300 ms), and while its text is selected. A click on the marker keeps it open when the pointer leaves. Esc, a click elsewhere or an edit closes it. It shows up to 400 old and 400 new lines, and scrolls.

## How it works

- Code: `app/client/editor/changes.ts` (gutter, popup), `lineDiff.ts` (line diff and which change a line belongs to, tested).
- The popup is not a CodeMirror hover, which only knows the text. `Hover` in `changes.ts` follows the pointer in the gutter.
- HEAD's text is not read from git. `git/base.ts` takes `git_working_diff` for the file and removes the diff from the text on disk (`git/original.ts`). Untracked files count as all added; outside a git repo there are no markers.
- All open editors share one `git_overview` per file change, and only a changed file asks for its diff. See [file-speed.md](file-speed.md).
- That base is read again on every `brisa:fs` event, so saves, commits and checkouts update the markers. A hidden tab reads it when it is shown.
- The comparison runs in the browser against the live text, 120 ms after the last edit. A big file (more than 250k line pairs) waits for a pause in typing, see [typing.md](typing.md).
- Side by side diffs do not add markers: they already show the changes.
