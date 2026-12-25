# Web Preview: only the part that changed

Chrome needs 130 ms and more to pack a picture of a whole page, and a typed letter waited for that. Issue 0182.

## How it works

While the page rests, the screencast sends pictures of a quarter of the width and height. They are quick to make and only say what changed (`app/client/preview/changed.ts`). A screenshot of that part, exact and in full quality, is then drawn in its place (`ChromeScreen.tsx`).

Whole pictures, as before, come:

- when more than a quarter of the page changes, or with the wheel,
- after a size change,
- while a page moves by itself: 9 changes in a row, less than 300 ms apart, without the mouse or keys.

Once the page rests again, an exact picture of all of it is taken and the small ones go on.

## Rules

- **A part spoils the pictures around it.** While Chrome takes one, the screencast shows only that part, told apart by `metadata.deviceWidth`. Such a picture is skipped, the part is taken once more, and the exact picture at rest makes up for what is still missing.
- **Two screenshots never run at once** (`shots.ts`), or the page's pictures keep the size of the part.
- **The place of a part counts from the top of the page**, not of what is in sight, so the scroll of the small picture is added.
- **Its edges are on a multiple of 4**, whole pixels at a scale of 1.25, 1.5 and 1.75 too.
- A blinking caret takes its part, but no exact picture of the page.

## Measured

Real app on Linux without a GPU, a page of 1848 x 924, medians of 25 keys. Each key changes the text and, four frames later, a square:

| Until the square shows | Before | After |
| --- | --- | --- |
| 8 keys per second | 632 ms | 173 ms |
| 3 keys per second | 534 ms | 273 ms |

Compared with Chrome's own picture after typing, hovering, scrolling, a change of the whole page and a new size, every pixel was the same at rest. Not measured with a GPU, nor on macOS or Windows.
