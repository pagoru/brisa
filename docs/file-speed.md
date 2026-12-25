# Opening and saving speed

Why a file opens and saves without waiting. Issue 0083.

Writing a file takes about 3 ms. What was slow came after it: about half a second after a save, the file watcher makes the views look again, and every open editor asked git for the whole status and a diff, several processes each. Those commands held the threads that also read files, so a file opened at that moment waited for all of them.

## A save never leaves half a file

The new text goes to `.brisa-<id>.tmp` beside the file, which then takes its place, so a full disk or a power cut leaves the old text. Links and permissions stay. A file with several names (hard links), another owner, or in a folder that takes no new files is written in place, and put back if that fails. Line endings stay as they are, also when another program changes them while the file is open (`app/client/editor/lineEndings.ts`).

## Rules

- One file change asks git for the overview once, whatever the number of open editors (`app/client/git/base.ts`). Only files that changed ask for a diff.
- A command that starts git or walks the project runs in `git::run::blocking`, never directly in an `async` command: those share a few threads with `read_file` and `write_file`.
- On Linux each watched folder costs, so `node_modules`, `target` and most of `.git` are not watched (`watch.rs`). Their changes were already ignored. In a project with 9,064 folders, 62 stay, and an install of 6,000 files takes 5 ms of Brisa's time instead of 229 to 1,016.

## Measured

The real app on Linux (debug build, Xvfb, this repo, 12 editors open), saving one file and opening another half a second later:

| | Before | After |
| --- | --- | --- |
| Git overview and diff requests per save | 26 | 3 |
| Longest wait of a `read_file` | 293 to 423 ms | 25 to 101 ms |
| Until the new editor shows | 603 to 651 ms | 203 to 288 ms |

Not measured on macOS.
