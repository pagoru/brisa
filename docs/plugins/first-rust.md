# A plugin in Rust

Big Files: a panel with the 50 biggest files of the project. Brisa draws it, so there is no TypeScript at all.

## Make it

It needs [Rust](https://rustup.rs) and the target `wasm32-wasip1`, which Brisa offers to add. Then Settings > Plugins > New Plugin, written in Rust.

`plugin.json`:

```json
{
  "id": "big-files",
  "name": "Big Files",
  "version": "1.0.0",
  "brisa": "1",
  "about": "The biggest files of the project",
  "icon": "chart",
  "core": "core",
  "optional": { "project": "1" },
  "permissions": { "files": "read" }
}
```

`core/Cargo.toml`:

```toml
[package]
name = "big-files"
version = "1.0.0"
edition = "2024"

[lib]
crate-type = ["cdylib"]

[dependencies]
brisa-api = "1"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
```

`core/src/lib.rs`:

```rust
use brisa_api::prelude::*;

#[derive(Clone)]
struct Big {
    path: String,
    size: u64,
}

/// The 50 biggest files of the project.
fn look(brisa: &Brisa) -> Result<Vec<Big>> {
    let mut all = Vec::new();
    for file in brisa.files().list("**/*", ListOptions::default().ignored(true))? {
        all.push(Big { size: file.size, path: file.path });
    }
    all.sort_by_key(|it| std::cmp::Reverse(it.size));
    all.truncate(50);
    Ok(all)
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let files = brisa.state(look(&brisa)?);

    let (host, list) = (brisa.clone(), files.clone());
    brisa.files().on_change(move |_| {
        list.set(look(&host)?);
        Ok(())
    });

    let host = brisa.clone();
    brisa.panels().add(
        Panel::new("big-files", "Big Files").icon("chart").render(move |_| {
            let all = files.get();
            let most = all.first().map_or(1, |it| it.size) as f64;
            ui::list(all.into_iter().map(|it| {
                let (host, path) = (host.clone(), it.path.clone());
                ui::row(it.path)
                    .bar(it.size as f64 / most)
                    .end(ui::bytes(it.size))
                    .on_click(move || host.panels().get("project")?.reveal(&path))
            }))
        }),
    )?;
    Ok(())
}
```

- `render` runs again when a `State` that it read changes.
- `clone()` of `Brisa`, `State` and the like gives another handle to the same thing.
- Crates from crates.io work when they build for `wasm32-wasip1`. Those that need C libraries or threads often do not.
- To share it: [publish.md](publish.md).
