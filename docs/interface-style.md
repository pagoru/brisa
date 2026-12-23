# Interface style

What every card, dialog and menu shares. Colors come from `app/client/tokens.css`. For narrow cards and windows, look at a card at 260 px.

- **Secondary text** (`--text-dim`) is at least 4.5:1 on cards and on dialogs, in every theme. Do not fade it further with `opacity`; that is for what is disabled.
- **Checkboxes and radio buttons** are drawn by Brisa in `app.css`, for every card. Do not set `accent-color` on them. Each has a label around it or an `aria-label`.
- **Menus:** keys and row buttons sit at the right edge. Give an item its key as `hint`, never inside its label. Items of tab menus with a key are drawn by `TabMenuItem.tsx`, since dockview draws only a label.
- **Forms:** fields and lists of one form have one height, 28 px.
- **Settings:** 16 px between groups with no heading between them. Every page of the sidebar shows without scrolling at 1400 x 900.
- **Title bar:** the path shows only when it says more than the file's name.
- **Files that are not text** say so, with a button that reveals them in the file manager. Brisa does not open them with the system, because that could start a program.
- **The problem counter** of the editor keeps its room at the end of the first two lines.
