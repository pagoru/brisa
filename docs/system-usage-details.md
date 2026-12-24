# System usage: an open row

In the [System Usage](system-usage.md) card, each row of "Brisa and its tasks" opens to what is behind its numbers. Issue 0156.

## What it shows

- **Parts**, which add up to the row. For Brisa: its window, core, network and commands (such as git). For a task, terminal or language server: its programs.
- **Charts** of its processor and memory, over the time picked at the top of the card.
- **Kept you waiting**, for Brisa: each key or click that the window took over 50 ms to answer, and in which panel. Red from 200 ms.
- **Facts**: how long it runs, processor time, threads, open files, folders and files watched, elements on screen, what it read and wrote.

While a row is open or the pointer is over the table, rows keep their order.

## How it is measured

| File | What it does |
| --- | --- |
| `app/core/src/usage/programs.rs` | Splits each program of Brisa into parts by program file, with each sample |
| `app/core/src/usage/details.rs` | The facts (`usage_details`), asked only for the open row |
| `app/client/usage/data.ts` | Names the parts, and keeps an hour of each program for the charts |
| `app/client/usage/waits.ts` | Slow answers |
| `Programs.tsx`, `ProgramDetails.tsx` | Draw it |

The web view tells slow answers by itself (Event Timing), so nothing runs for them. A freeze during which nobody types or clicks is not in the list: for those there is [the stall log](threads.md#finding-a-freeze). The hour of the charts and the slow answers start again when Brisa does.

## What is left out

What a system does not tell is not shown.

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Parts of Brisa | All | All, and Graphics | Window has all processes of the web view |
| Threads | Yes | Yes | No |
| Open files | Yes | Yes | No |
| Folders and files watched | Yes | No | No |
| Slow answers | Yes | From 26.2 | Yes |

A command that starts and ends between two samples, as git often does, is in no number. Processor time, and what was read and written, are of the processes that still run.

## Each plugin

Not there yet: it needs [plugins](https://github.com/pagoru/brisa/blob/issues/open/0154-plugin-api.md) first. Programs and Rust plugins will have numbers of their own. TypeScript plugins share the window, whose web view tells no memory or GPU for a part of a page, so only their processor time can be estimated.
