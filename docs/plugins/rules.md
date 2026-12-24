# Speed and look

What Brisa expects of a plugin, and what it does when that is not met.

## Speed

- **Start in under 50 ms.** Add panels and commands, and leave the rest for when it is used. Settings > Plugins shows how long each one took.
- **Stop what nobody sees.** `shown` of a panel turns false behind a tab; `time.every` stops by itself in a project that is not on screen.
- **Never keep the window waiting.** In TypeScript, anything over 16 ms belongs in Rust or in a worker. Brisa measures it: a plugin that holds up the window for over 200 ms three times gets a note in Plugins, with the button Turn Off.
- **`row` and `text` run for every row while scrolling.** Look things up in a `Map`, and read no files there.
- **No endless animations.** Follow the [rules for redraws](../redraws.md).

## Long work in Rust

A call to the disk or the network makes the plugin wait, not the window. But one plugin does one thing at a time, so its panel does not answer meanwhile. Work of more than about 100 ms goes in a job, which runs beside the plugin and shows in Background Tasks:

```rust
use brisa_api::prelude::*;

#[brisa_api::job]
fn count(brisa: Brisa, job: Job, pattern: String) -> Result<usize> {
    let files = brisa.files().list(&pattern, ListOptions::default())?;
    let mut lines = 0;
    for (at, file) in files.iter().enumerate() {
        if job.stopped() {
            break;
        }
        job.progress(at as f64 / files.len() as f64, &file.path);
        lines += brisa.files().read_text(&file.path)?.lines().count();
    }
    Ok(lines)
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.commands().add(Command::new("count", "Count Lines of Rust", move || {
        let told = host.clone();
        host.jobs().start("Counting lines", "count", "**/*.rs")?.on_end(move |lines| {
            told.dialogs().toast(&format!("{} lines", lines?), Tone::Good);
            Ok(())
        });
        Ok(())
    }))?;
    Ok(())
}
```

A job has its own memory. It gets its input and gives its result, and shares nothing else.

## Limits of a Rust plugin

512 MB of memory for each project, 64 MB for the built file, 2 seconds for `on_stop`. A closure that runs for 10 seconds outside a job is stopped, with an error in the log.

## Code

In TypeScript, factory functions with closures, no classes: see [the example](first-typescript.md#when-it-grows).

## Look

- Use Brisa's components first. Your own ones take [colors by name](api/theme.md), never fixed.
- Panels work from 200 pixels wide.
- Say what a button does: "Delete Table", not "OK". Names of commands Are Written Like This.
- An empty panel says how to fill it.
- Toasts are for what people did not just ask for, and they are rare.
