# Logo

One continuous line: a breeze that blows in as a wave and curls back.

<img src="../assets/logo/brisa-color.svg" width="96" alt="Brisa logo">

## Files

| File | Use |
| --- | --- |
| `assets/logo/brisa.svg` | The source. Takes the color of the text around it (`currentColor`) |
| `assets/logo/brisa-color.svg` | Fixed blue, `#3574f0` |
| `assets/logo/png/` | Blue on transparent, 16 to 1024 px |
| `app/core/icons/` | App icons: blue mark on transparent, filling the canvas |
| `app/client/public/favicon.svg` | Favicon, with a slightly heavier line |

In the app the mark is `logo` in `app/client/icons.tsx`, shown in the header and on the start screen. Its CSS must give the `<svg>` a size: WebKit otherwise draws it 0 by 0.

## Rules

- One color, a stroke with round ends, never filled.
- Keep it square (24 by 24 grid, line width 2) and do not stretch or rotate it.
- On a busy or blue background, use `brisa.svg` in white or near black.

## Changing it

Edit `assets/logo/brisa.svg`, then remake every other file:

```sh
sh assets/logo/generate.sh
```
