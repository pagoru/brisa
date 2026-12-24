# APIs of the official panels

Every panel can be opened, changed and extended with [panels](../api/panels.md) and [slots](../api/slots.md). These add what is particular to each one.

- [git.md](git.md): Changes and Log
- [database.md](database.md): connections, queries, and new kinds of databases
- [preview.md](preview.md): Web Preview and Devtools
- [http.md](http.md): HTTP Requests
- [services.md](services.md): Docker and S3 Buckets
- [info.md](info.md): Project, TODO, Statistics and System Usage
- [people.md](people.md): Issues, GitHub, Chat and Workflows
- [ai.md](ai.md): AI Completion

Those of the editor, terminals, tasks, problems and git are big enough to be parts of `brisa` itself: see [the API](../api/README.md).

## Getting one

In TypeScript, `use` gives it. In Rust each one has a function that fails while the plugin is off.

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.commands.add({ id: "home", title: "Show Home Page", run: () => brisa.plugins.use("preview").open("/") });
});
```

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.commands().add(Command::new("home", "Show Home Page", move || host.preview()?.open("/")))?;
    Ok(())
}
```

Name the plugin in `requires`, or in `optional` and use `maybe`.
