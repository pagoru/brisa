# Terminal output

How what a task prints reaches the window without holding up typing. Issue 0077.

A task runs in its own process, but xterm draws in the window, which has one thread. Before, every read from the terminal was a message to the window, without a limit, and key presses waited behind them.

## One piece at a time

1. A reader thread per terminal gathers the output (`app/core/src/output.rs`).
2. A sender thread gives the window one piece, 64 KB at most.
3. The window draws it and answers with `pty_ready`. Only then does the next piece go out, with all that was printed meanwhile.

- The first piece goes out at once, so the echo of a key in the terminal is not delayed.
- Up to 1 MB waits in the core. Past that the program that prints pauses, as in any terminal, until there is room. Nothing is lost.
- Without an answer for 2 seconds the next piece goes out anyway.
- Closing a terminal lets go of both threads.

## While typing

`handle` in `app/client/cards/terminalOutput.ts` waits 150 ms before it asks for the next piece while someone types outside that terminal. A task that prints more than about 400 KB/s for a while is slowed down until typing stops. With `editor.pauseWhileTyping` off, it never waits.

A hidden window asks at once, because its timers are slowed down.

## Measured

Key press to the frame after it, in Chromium with a worker in place of the core (the real app also pays for its own messaging):

| Output | Before p50 / p95 / max | After p50 / p95 / max |
| --- | --- | --- |
| None | 12 / 19 / 23 ms | same |
| 2 MB/s | 16 / 20 / 20 ms | 13 / 25 / 31 ms |
| 20 MB/s | 48 / 122 / 170 ms | 13 / 34 / 53 ms |

## Terminal menu

Right-click a terminal for Copy (needs selected text), Paste, Select All and Clear. Copy takes plain text. Paste is bracketed when the program asks for it, so a shell waits for Enter. In a program that uses the mouse, the right button goes to it: hold Shift for the menu. On Linux this is untested.
