# Drawing on the code

```ts api
/** Give a line, or a range. Several of these can go together. */
export interface Mark {
  line?: number;
  range?: Range;
  /** An icon beside the line number. */
  gutter?: Icon;
  /** Paints the line, or the range. */
  tone?: Tone;
  underline?: "line" | "wave" | "dots";
  /** Your own class, with the CSS of the plugin. */
  className?: string;
  /** After the line, dim. */
  after?: string;
  /** Between this line and the one above it. */
  above?: (width: number) => ReactNode;
  /** On hover, as Markdown. */
  hover?: string;
  /** On the scrollbar too. */
  overview?: boolean;
  onClick?: () => void;
}
```

```rust api
impl Mark {
    pub fn line(line: u32) -> Self;
    pub fn range(range: Range) -> Self;
    pub fn gutter(self, icon: &str) -> Self;
    pub fn tone(self, tone: Tone) -> Self;
    pub fn underline(self, kind: Underline) -> Self;
    pub fn after(self, text: &str) -> Self;
    pub fn above(self, draw: impl Fn() -> View + 'static) -> Self;
    pub fn hover(self, markdown: &str) -> Self;
    pub fn overview(self) -> Self;
    pub fn on_click(self, run: impl Fn() -> Result<()> + 'static) -> Self;
}
pub enum Underline { Line, Wave, Dots }
```

- `editor.marks` runs when the text or a state that it read changes, not on every key: until it answers, the marks move with their text.
- Give marks for the whole file. Brisa draws those in sight.

## Example: who has to look at this

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.editor.marks((file) =>
    file.text().split("\n").flatMap((text, at) =>
      text.includes("@review") ? [{ line: at + 1, gutter: "eye", tone: "warning" as const, after: "needs a second look" }] : []
    )
  );
});
```

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    brisa.editor().marks(|file| {
        (1u32..)
            .zip(file.text().lines())
            .filter(|(_, text)| text.contains("@review"))
            .map(|(line, _)| Mark::line(line).gutter("eye").tone(Tone::Warning).after("needs a second look"))
            .collect()
    });
    Ok(())
}
```

## CodeMirror itself

The editor is CodeMirror 6. In TypeScript, `editor.extend` takes any of its extensions, so all that it can do is open: key handling, folding, other ways to draw.

```tsx
import { plugin } from "@brisa/api";
import { EditorView } from "@codemirror/view";

export default plugin((brisa) => {
  brisa.editor.extend((file) => file.language === "markdown" ? EditorView.lineWrapping : []);
});
```

Import `@codemirror/*`, `@lezer/*`, `react` and `dockview-react` as usual: a plugin gets the copies that Brisa runs, and must not bundle its own.
