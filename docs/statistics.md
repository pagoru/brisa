# Statistics card

Add it with **+ > Statistics** in the title bar. It moves, pins and saves in [views](views.md) like any card.

## Files

Total lines, files and size, then one row per format (extension): files, lines, lines per file, longest file and size. Click a column to sort. The ten longest files open on click.

- Files ignored by `.gitignore` are left out.
- Binary files and files over 4 MB count no lines.
- Lines include blank lines and comments. Lock files count too.
- Only the first 20,000 files are counted.

## Growth

Stacked lines or files per format over time. The seven largest formats get a color; the rest are "other". Point at the chart to read a date.

## Replay

A small take on [Gource](https://gource.io): the history played commit by commit. Folders are clusters, files are dots colored by format, changed files light up and removed ones fade. Play, pause, drag the slider or change speed. At 1× a history takes about half a minute (3 to 60 commits per second).

It does not show authors moving around, zoom or pan, or export video.

## History rules

- Follows the current branch's first parents, so a merge counts once.
- A renamed file counts as removed and added.
- Only the latest 5,000 commits play one by one; older ones are folded into the start.
- Read when the tab is first shown and on **Refresh**, not on every save.

Code: `app/core/src/stats.rs`, `app/client/stats/`.
