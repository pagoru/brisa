# Project colors

Settings > This project > Project > Background picks the colors of the open project: the [glow](window.md) behind the window, the badge and the card in the [project menu](project-cards.md) (issue 0104).

- One to four colors. Click a color to change it, `+` adds one, the `x` on a color removes it, Reset goes back to the colors that the project's name gives.
- They apply while you pick, in every Brisa window.
- With own colors, the Glow settings Colors and Hue spread do not count for that project. Intensity and Motion do.
- Very dark and very light colors are pulled in, so the header stays readable. The badge and the card use the hue at a fixed lightness; a gray stays gray.

## Where they are kept

In your `settings.json`, not in the project, so nothing has to be committed and teammates keep their own:

```json
"appearance.projectColors": { "my-shop": ["#3574f0", "#d5389a", "#1fae9b"] }
```

The key is the folder's name, as for the automatic colors. Two folders with the same name share their colors, and a project whose folder has another name on another computer has its own there.

## Sync

They travel with [settings sync](sync/README.md), which has to be on. [Merging](sync/merging.md) works per project, so changing different projects on two computers never conflicts. The same project changed on both: the newer change wins, with a conflict note.

With project colors in `settings.local.json`, that computer uses only those and does not sync them.

Code: `app/client/projectColors.ts` (conversions), `app/client/glow.tsx`, `app/client/settings/ProjectColors.tsx`, `app/client/sync/merge.ts`.
