# Redraws while nothing happens

Why what moves on its own moves in steps, except spinners. Issues 0148 and 0164.

On Linux (WebKitGTK) any change, even a 12 px spinner, makes the web view put the whole window together again on the GPU. A smooth animation does that at the screen's full rate for as long as it runs. A terminal with a program open, such as Claude Code, has a spinner all that time.

## Rules

- **An endless animation uses `steps()`, 12 changes a second at most.** `pace.test.ts` fails on a smooth one.
- **Spinners are the exception: they turn smoothly**, chosen over the GPU time it costs. Settings > Terminal > Smooth spinner (`terminal.smoothSpinner`, on), turned off, moves them in 12 steps a second. They all use the `.spinner` class and `--spinner-pace`, also the ring on the rail.
- **All of them change at the same moments.** `app/client/pace.ts` moves each start to a shared clock, so two spinners and the glow cost as much as one spinner.
- **The glow moves 6 times a second** (12 on fast, 3 on slow), a share of the same clock.
- **A glow that holds still has no animation.** A paused one keeps a layer for each of its four blobs, and every redraw mixes them. `settle` in `glow.tsx` writes down where each is, and lets it go on from there. It holds while another app is in front, and in a big window (above about 1920 x 1200 CSS pixels, issue 0067).
- **No transitions on what changes all the time**, such as the bars of [System usage](system-usage.md).

## Measured

Real app on Linux (WebKitGTK, no GPU, so the processor does its work), redraws of the whole window per second on a 60 Hz screen. A faster screen has more with a smooth spinner. "In steps" is Smooth spinner off; on, the two rows with a program running are as before.

| | Before | In steps |
| --- | --- | --- |
| Terminal idle, Brisa in front | 40 | 8 |
| A program running in it, Brisa in front | 60 | 14 |
| The same, another app in front | 60 | 14 |

About 2 a second of these are the numbers in the header. Drawing one with the glow held takes 15 ms of processor time in a small window, down from 40.

Not measured with a real GPU, nor on macOS or Windows.
