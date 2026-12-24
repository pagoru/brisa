# Scrollbars

On Linux Brisa styles its scrollbars itself (`app/client/scrollbars.css`): a thin bar over a clear track, always shown while there is something to scroll, brighter under the pointer. It takes 8 px at the edge of its list. macOS and Windows keep the system's scrollbars.

## Why

WebKitGTK's own scrollbars float over the content. When the web view draws without GPU layers, it paints them last, after the whole page. So the scrollbar of the Project panel showed through the project list, the menus and the dialogs over it (issue 0153). No `z-index` or `will-change` helps there. A scrollbar with `::-webkit-scrollbar` styles is painted with its own element instead, so whatever is above the list covers it.

## Rules

- Do not set `scrollbar-width` or `scrollbar-color` to restyle a bar: on Linux they bring back the web view's own one. Where macOS needs them, add the class to the last rule of `scrollbars.css`; `scrollbars.test.ts` checks it. `scrollbar-width: none` is fine, since nothing is drawn.
- The styles hang on the `linux` class of `<html>`, set by `roundedWindow.ts` in every window, also when maximized. It is set before the first list appears: bars that already exist do not change.

## Check it

Look in WebKitGTK, not in Chromium. Start with `WEBKIT_DISABLE_DMABUF_RENDERER=1` if the GPU layers hide the problem, scroll the Project panel, and open the project list over it.

`scrollbar-gutter` does nothing for these scrollbars in WebKitGTK, although it says that it knows it. A page that must not move sideways has `overflow-y: scroll` under `.linux`, as the pages of Settings do.
