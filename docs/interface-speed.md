# Speed of the start and of long lists

What the window draws first, and what waits. Issues 0139, 0178 and 0180.

## Rules

- **Only editors on screen are built at start.** A project comes back with all its tabs, and an editor costs 50 to 100 ms. `EditorCard` builds one behind another tab when it is shown, or in its turn: `later.ts` runs one job every 200 ms from 2.5 s on, and none while typing. Files with unsaved text (`brisa.draft:`), archives and files with a position to jump to do not wait.
- **A big folder shows its first 120 rows at once.** The rest follow in a React transition, which does not hold up the window (`Folder` in `FilesCard.tsx`).
- **Find in Files draws 100 results**, and 100 more each time the end comes near, by scrolling or with the arrows. The rows are memoized: an arrow key draws two of them again, not a thousand.
- **The rows of the git log are memoized**, with callbacks that keep their identity, and dates use one `Intl.DateTimeFormat`. `toLocaleDateString` makes a new one on every call.
- **Search Everywhere ranks the project's files only when the query, the folder or the tab changes**, and lists the folders only while one is picked.
- **The project tree does not wait for Git at the start.** It shows with the last known status (`lastStatus.ts` in the project plugin), corrected when Git answers. A status of more than 1,000 paths is not kept.
- **No `:has()` with a sibling selector on a class that lists share**, such as `.row ~ .row`. WebKit then checks the whole window for each row that any tree gets, also with the panel of the rule closed.

`content-visibility: auto` on the rows of the tree was tried and left out: closing a big folder got slower.

## Measured

Real app on Linux (WebKitGTK, no GPU, debug build), a project of 6,400 files, medians of 5 to 12 runs:

| | Before | After |
| --- | --- | --- |
| Start, 18 open tabs | 2.9 s | 1.1 s |
| Start, 6 open tabs | 1.6 s | 1.1 s |
| Open a folder with 1,500 files, first rows | 495 ms | 77 ms |
| Find in Files, first results | 492 ms | 320 ms |
| Click a commit in the log | 82 ms | 32 ms |
| First look at a tab the start left for later | 124 ms | 153 ms |

Issues 0178 and 0180, a project of 7,800 files, debug build:

| | Before | After |
| --- | --- | --- |
| Start, project tree shown | 1.8 s | 1.0 s |
| Open a folder with 1,500 files, first rows | 248 ms | 150 ms |
| The same, window held up in total | 675 ms | 484 ms |
| Close it | 236 ms | 87 ms |

Switching tabs, Settings and Search Everywhere did not change: all are around 0.1 s. Not measured on macOS or Windows.
