# Glass

Settings and every dialog are glass: a see-through surface that blurs what is behind it. The window itself is solid.

All of it is in [`app/client/glass.css`](../app/client/glass.css).

| Gets the glass | Class |
| --- | --- |
| Settings | `.settings` |
| Questions, messages, passwords | `.app-dialog` |
| Forms and reviews, also those of plugins | `.dialog` |
| Find in Files, Search Everywhere, Recent Files | `.find-files` |

A new dialog uses one of these classes and needs no style of its own for it. Menus and hover cards are not glass.

## The blur

It is on a `::before` layer. A `backdrop-filter` on the box itself would become the reference for the `position: fixed` popups inside. A dialog that scrolls as a whole (`.s3-wide`) blurs itself, as a layer would scroll away.

The blur is only worked out while a dialog is open.
