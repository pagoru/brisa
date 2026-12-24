# System usage

How much of the computer's processor (CPU), graphics processor (GPU), memory and disk is in use, and which part of it is Brisa's. Brisa's part is drawn in blue: the app, its other windows, and all they started, such as tasks, terminals, language servers and the preview's browser. The rest is gray.

## Where it shows

- **Header**: a bar and a percentage for each (of several GPUs, the busiest), always in sight. Click for the card, right-click to hide it. Below 1150 px only the bars stay.
- **Rail**: the button is the four bars. Hover for the numbers, with a line for each GPU, and what is busiest.
- **System Usage card**: charts of the last minute, 10 minutes or hour, one for each GPU, and a table of programs, those of Brisa or all. A task's name opens its console, and its stop button [stops it](running-tasks.md). A row of Brisa [opens to its parts](system-usage-details.md).

Memory and disk turn red when they are nearly full. A busy processor or GPU is no problem, so those never do. The disk's percentage is how full the project's disk is; its chart is what all disks read and write.

## Settings

Settings > **System usage**. `usage.enabled`, in [Plugins](plugins/turning-off.md), turns it all off: nothing is measured, and the hour kept is forgotten. `usage.header` hides only the header's part. `usage.cpu`, `usage.gpu`, `usage.memory` and `usage.disk` choose what shows, `usage.interval` how often it is measured (2 seconds), `usage.warnAt` when it turns red (90%).

## How it is measured

The window asks (`usage_read`) while something shows the numbers; between two asks nothing runs. One `Meter` for each app process takes the sample with the `sysinfo` library (0.38: newer ones need a newer Rust than Brisa) and keeps an hour of them.

| File in `app/core/src/usage/` | What it does |
| --- | --- |
| `measure.rs` | Takes a sample |
| `programs.rs` | Puts processes together as programs |
| `gpu.rs` and `gpu/` | The GPUs, one file for each system |
| `disk.rs` | Room and traffic of disks |

A process belongs to the nearest parent that Brisa knows: a terminal, a language server, the type service, the preview's browser or the app. One whose shell is gone is found by its terminal session (macOS, Linux), and the web view's processes on macOS by the app they work for. All others go by their program file. The 40 largest are listed, the rest is one line.

In the window, `app/client/usage/store.ts` asks and `data.ts` names the programs.

## What each system tells

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| GPU | AMD: the driver's number. Intel: the sum of the programs that can be read. NVIDIA: its library, without Brisa's part | All, without the memory of cards | All, as the Task Manager counts |
| Memory of a program | Without what it shares | As Activity Monitor counts | Working set |
| Disk traffic | All real disks | The busiest disk | The busiest disk |

## GPUs

Every GPU has its chart. That of the desktop comes first on Linux and Windows. In the table, a program's GPU is the one it uses the most.

An **integrated** GPU has no memory of its own, so its memory is what it uses of the computer's: on AMD the part set aside for it and what it takes on top. Intel's tells none on Linux. How each system knows that one is integrated:

- Linux: AMD's have a `vddnb` sensor, Intel's are on the PCI bus `0000:00`, and those not on PCI all are. AMD's name comes from libdrm's `amdgpu.ids`, since the list of all devices has only code names such as "Phoenix1".
- macOS: all but those of AMD and NVIDIA.
- Windows: those with less than 1 GB set aside. One with more passes for a card.

Asking a card keeps it awake. On Linux, one that sleeps counts as 0% and is not asked. One that could sleep and is idle is left alone for 15 seconds at a time, so work on an NVIDIA card may show that much later. A GPU that gives no number says so in the card and is left out of the header.
