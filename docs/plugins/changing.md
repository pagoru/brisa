# Changing what is there

Take the first one that does the job. The further down, the more it can do, and the easier an update of Brisa breaks it.

| Want | Use | Breaks with updates |
| --- | --- | --- |
| Colors, fonts, icons | [theme](api/theme.md) | Never |
| Something more in a menu, in the rail or in the search | [commands and menus](api/commands.md) | Never |
| Draw something in a panel or the header | [slots](api/slots.md) | Never |
| Rows of a list: icon, color, text, hidden | [`change` with `row`](api/panels-change.md) | Never |
| Something above or below a panel | `change` with `before`, `after` | Never |
| Stop, change or follow what Brisa does | [hooks](api/hooks.md) | Never |
| What a panel offers of its own, such as a kind of database | [its API](panels/README.md) | Never |
| Behavior of the code editor | [CodeMirror extensions](api/editor.md) | With a new CodeMirror |
| Another panel in place of one | `change` with `replace` | When the old one gets something new |
| Around or inside a panel | `change` with `wrap` | It can |
| The header or the rail as a whole | `replaceHeader`, `rail.replace` | It can |
| CSS over Brisa's own classes, or its DOM | [`theme.css`](api/theme.md) | Often |

"Never" means within a [version of the API](versions.md).

## Two plugins, one place

- `row`, `menu`, `actions`, `before`, `after` and slots add up, in the order of installation. For one value, such as the icon of a row, the last one wins.
- `wrap` goes around what the ones before gave.
- `replace` has room for one. Plugins says which one won, and right-click on the tab of the panel > Drawn by changes it, also back to the official one.

## Seeing who did it

Right-click on a tab > Changed by lists the plugins that touch that panel, with a switch for each one in this panel. Good when two do not get along.

## An error in a change

An error in `row`, `before` or a slot takes out that change only, not the panel, and Plugins shows it. An error in `replace` brings the official panel back.
