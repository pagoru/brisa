# What the official panels offer

Every panel can be opened, changed and extended with [panels](../api/panels.md) and [slots](../api/slots.md). These add what is particular to some of them. They do what the panel does, with its questions, also while the panel is closed.

- [info.md](info.md): Project, Changes, Log, TODO, Statistics and System Usage
- [preview.md](preview.md): Web Preview
- [http.md](http.md): HTTP Requests
- [services.md](services.md): Docker, S3 Buckets and databases
- [people.md](people.md): Issues, GitHub and Workflows

Those of the editor, terminals, tasks, problems and git are big enough to be parts of `brisa` itself: see [the API](../api/README.md). AI Completion and Chat offer nothing yet, and Chat never will give messages: it is encrypted between two people.

## Getting one

Name the plugin in `requires`, or in `optional` and use `maybe`. People see what it lets yours do before they turn it on.

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.commands.add({ id: "home", title: "Show Home Page", run: () => brisa.plugins.use("preview").open("/") });
});
```

Rust calls the same things by their name, and `serde` reads the answer. A state is read with `name.get` and set with `name.set`:

```rust
use brisa_api::prelude::*;

#[derive(Deserialize)]
struct Service {
    name: String,
    state: String,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.commands().add(Command::new("wake", "Start What Is Stopped", move || {
        let all: Vec<Service> = host.plugins().call("docker", "services", ())?;
        for it in all.iter().filter(|it| it.state != "running") {
            host.plugins().call::<Value>("docker", "up", &it.name)?;
        }
        host.plugins().call("changes", "message.set", "Start the services")
    }))?;
    Ok(())
}
```

A call from Rust takes one value, so of those with more only the ones that need the first work.
