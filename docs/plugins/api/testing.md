# Tests

`brisa plugin test` runs the tests of both halves with a made-up Brisa: files in memory, no window, and time that you move. Plugins > Yours has a button for it.

```ts api testing
/** From "@brisa/api/testing". */
export function start(plugin: Plugin, options?: {
  files?: Record<string, string>;
  settings?: Record<string, unknown>;
  /** What programs and addresses answer. Anything else fails. */
  programs?: Record<string, (args: string[]) => Partial<Output>>;
  addresses?: Record<string, () => Response>;
}): Promise<Bench>;
export interface Bench {
  readonly brisa: Brisa;
  /** The text of a panel, a row on each line. */
  text(panel: string): string;
  click(panel: string, label: string): Promise<void>;
  type(panel: string, field: string, text: string): Promise<void>;
  /** Files as they are now. */
  readonly files: Record<string, string>;
  /** Toasts and questions, with what to answer next. */
  readonly said: string[];
  answer(value: unknown): void;
  pass(seconds: number): Promise<void>;
  stop(): Promise<void>;
}
```

```rust api testing
pub fn start(plugin: fn(Brisa) -> Result<()>) -> Bench;
impl Bench {
    pub fn with_file(self, path: &str, text: &str) -> Self;
    pub fn with_program(self, program: &str, output: Output) -> Self;
    /// Starts it, after the `with_…`.
    pub fn go(self) -> Result<Self>;
    pub fn brisa(&self) -> Brisa;
    pub fn text(&self, panel: &str) -> String;
    pub fn click(&self, panel: &str, label: &str) -> Result<()>;
    pub fn file(&self, path: &str) -> Option<String>;
    pub fn pass(&self, seconds: f64);
}
```

## Example

```tsx test
import { start } from "@brisa/api/testing";
import bookmarks from "./main.tsx";

Deno.test("a mark shows in the panel", async () => {
  const bench = await start(bookmarks, { files: { "a.ts": "const a = 1;\n" } });
  await bench.brisa.editor.open("a.ts", { line: 1 });
  await bench.brisa.commands.run("bookmarks.toggle");
  if (!bench.text("bookmarks").includes("const a = 1;")) throw new Error("No mark");
  await bench.stop();
});
```

```rust test
#[test]
fn biggest_first() -> Result<()> {
    let bench = brisa_api::testing::start(start).with_file("a.txt", "a").with_file("b.txt", "bbb").go()?;
    assert!(bench.text("big-files").starts_with("b.txt"));
    Ok(())
}
```

What only a real window shows, such as how it looks, is tried by running the plugin from its folder: see [developing](../develop.md).
