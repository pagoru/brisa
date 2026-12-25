# Preview socket in a worker 

Settings > Preview > **Preview socket in a worker** (`preview.worker`), on by default (a restarting dev server reloads the page, and its frames used to freeze the window). Restart Brisa after changing it.

The DevTools socket of the Web Preview then lives in a Web Worker (`app/client/preview/cdpWorker.ts`). The worker reads and parses every message, decodes each screencast frame (base64, then PNG or JPEG) and hands the card a ready bitmap. The window's thread no longer receives or decodes frames; it only draws the bitmap, acks frames ([when](preview-frames.md#performance)) and sends input. Other messages are passed through unchanged.

It is the same window, so it behaves the same on Wayland, macOS and Windows.

Tried and dropped: a separate frameless window (Wayland cannot place it) and a Tauri child web view (misplaced on Linux, broke resizing).

Not done: the screenshots that sharpen a resting page still travel through the main thread, and the Chrome process itself is not throttled. See [preview-frames.md](preview-frames.md#performance).
