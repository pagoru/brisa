# Speed of a view switch

Showing a [view](views.md) loads a whole dockview layout. The work itself is small; what costs is laying out the page, so the rule is: **lay out once, and only the cards on screen**.

## What keeps it fast

- **Dockview does not measure during a load.** It measures after each step (tab bars, floating cards, its own frame), and each measure forced a layout. `holdLayout` answers those reads: with the size from before the load for what cannot change, with 0 for tabs, which `showActiveTabs` scrolls into view once at the end.
- **It works on the project that is shown.** Each open project has its own card area in the page. Always take it from the project's dock (`cardArea`), never the first `.dv-dockview` of the document.
- **Editors behind another tab are `display: none`** (`showNow.ts`), and stay so when their view comes back (`hideStash`).
- **Parked cards**, the ones of other views, have `content-visibility: hidden`: their contents are not laid out, and their box and scroll stay. Web views without it lay them out as before.
- **Writes go before reads.** After the load: minimized cards, the stash, then the tabs, then the focus.
- **Props of `DockviewReact` are constant.** A new function or object on each render, such as an inline `watermarkComponent`, makes dockview lay everything out again.
- Editors wait for the loaded layout before restoring scroll and focus. Discord presence is told once, after.

## Measured

Real app on Linux (WebKitGTK, no GPU), 15 open files in three views, from the click until the window is idle:

| Open projects | Before | After |
| --- | --- | --- |
| One | 1.7 s | 0.7 s |
| Two, in the second | 6 s | 1 s |

About 0.1 s of each frame there is drawing without a GPU, which a real computer does not pay.

## How to measure

- In the app: `debug.viewTiming` (Settings, Debug) opens a file after each switch with the handler time, the first two frames and the reads that forced a layout. More than about 30 reads, or an asker other than `showActiveTabs`, means something measures during the load again.
- In detail: start Brisa with `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333` (Linux, debug build) and record JavaScript samples with the web inspector. Look for native reads such as `offsetHeight`, `scrollTop` and `getBoundingClientRect`.

Code: `app/client/views/holdLayout.ts`, `ViewBar.tsx` (`load`), `app/client/project.ts` (`hideStash`).
