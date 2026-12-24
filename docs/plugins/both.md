# TypeScript and Rust together

The panel in TypeScript, with everything React can do, and the heavy part in Rust. `plugin.json` names both:

```json
{
  "id": "hashes",
  "name": "Hashes",
  "version": "1.0.0",
  "brisa": "1",
  "about": "The checksum of a file",
  "main": "src/main.tsx",
  "core": "core",
  "requires": { "project": "1" },
  "permissions": { "files": "read" }
}
```

Rust answers by name:

```rust
use brisa_api::prelude::*;

#[derive(Serialize)]
struct Sum {
    size: usize,
    sum: String,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.answer("sum", move |path: String| {
        let data = host.files().read_bytes(&path)?;
        let sum = data.iter().fold(0xcbf29ce484222325u64, |sum, byte| (sum ^ u64::from(*byte)).wrapping_mul(0x100000001b3));
        Ok(Sum { size: data.len(), sum: format!("{sum:016x}") })
    });
    Ok(())
}
```

TypeScript asks, and gets a Promise:

```tsx
import { bytes, plugin } from "@brisa/api";

type Sum = { size: number; sum: string };

export default plugin((brisa) => {
  brisa.menus.add("project", (path) => [{
    label: "Copy Checksum",
    run: async () => {
      const { size, sum } = await brisa.call<Sum>("sum", path);
      await brisa.clipboard.write(sum);
      brisa.dialogs.toast(`Copied the checksum of ${bytes(size)}`);
    },
  }]);
});
```

- Nothing turns TypeScript into Rust by itself. To move something, write it as an answer in Rust and leave the panel in TypeScript.
- What goes across is what JSON can hold. `Vec<u8>` and `Uint8Array` go across as they are, without becoming text.
- The other way works the same: `brisa.answer` in TypeScript and `brisa.call` in Rust.
- For parts that come little by little, Rust calls TypeScript with each one.
- Both halves share `storage`, `settings` and `log`.
- **Calls**, in [Plugin Tools](develop.md), shows each one with its time.
- A call waits until both halves have started, so the order does not matter.
