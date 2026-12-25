# Web Preview frames

How the pictures of [Chrome](preview-chrome.md) reach the card.

## Performance

Frames are drawn straight to the canvas through refs (no React state per frame) and decoded off the main thread (`createImageBitmap`). To keep typing smooth:

- **Only the part that changed** is taken in full quality while the page is mostly still, see [preview-parts.md](preview-parts.md).
- **Frame rate cap.** The next screencast frame is only sent after an ack, so Brisa delays the ack to hold `preview.maxFps` (default 30) while a page moves by itself. Chrome drops what changes during that wait, often the last frame of a change, so for one second after the page was used the ack goes right away. Identical frames are skipped.
- **Screenshots wait for the input.** Chrome holds the mouse and keys back while it takes one (up to 130 ms), so none is taken within 700 ms of either.
- **One move at a time.** The next mouse move or turn of the wheel waits for the page's answer (`preview/pointer.ts`), and newer ones are merged into it. A busy page no longer trails behind the pointer. Buttons and keys never wait.
- **Sharpness.** Chrome takes screencast frames at its own scale, not at the one set for a page, so it starts with `--force-device-scale-factor` of the sharpest connected screen. A sharper screen connected later gets soft moving frames until Brisa restarts.
- **Low-res tiles.** Chrome starts with `--disable-low-res-tiling`: otherwise moving content (a page change) is first drawn from coarse tiles and the screencast captures them as a brief blur.
- **Lossless.** Frames are always PNG, never compressed or scaled down. Do not use JPEG, not even only while the page is used: Chrome stores its color at half the detail at any quality, which dulls thin colored text. A sharp screenshot still refreshes the picture after 250 ms of rest and after a page change (including routes inside a single-page app); a failed or overtaken one is retried, since a still page sends no more frames.
- **Frame log.** Settings > Debug > Log Preview frames records frame sizes, canvas sizes, clicks and page changes (last 400 lines, shown and copyable below the setting).
- **Pause while typing.** With `preview.pauseWhileTyping` (default on), the screencast stops when a key is pressed outside the screen and restarts 700 ms after the last key (the shared signal in [typing.md](typing.md)).
- **Hidden cards.** The screencast also stops when the card is not visible (another tab, minimized) or the window is hidden.

Set in Settings > Preview. Changes apply right away.

### Measured

Linux without a GPU, 4 cores, a page of 1848 x 926 (issue 0167).

- Chrome alone: with the ack held back, 22 of 40 short changes lost their last frame; sent right away, 1 of 100 did. On a busy page 27 mouse moves waited in line, now one.
- Real app: the longest wait for the end of a change went from 730-800 to 520 ms. The typical delay did not change: it was the packing and unpacking of a PNG of the whole page, now rare ([preview-parts.md](preview-parts.md)).

Not measured with a real GPU, nor on macOS or Windows.

## Size changes

The page takes the size of the card when it rests, also after a [view switch](views-speed.md). Two rules in `app/client/preview/shots.ts` keep it from being stretched:

- **Never set the size during a screenshot.** Chrome puts the page back to the size it had when `Page.captureScreenshot` started, so a size set in its first ~20 ms is lost for good. Take screenshots with `page.shoot()` and set sizes inside `page.resize()`: the size waits for the screenshot, usually under 50 ms.
- **Pictures of another shape are skipped.** Chrome can send a frame of the old size right after a resize. The next frame, or the sharp screenshot at rest, has the new one. In the frame log they read `skipped (old size)`.
