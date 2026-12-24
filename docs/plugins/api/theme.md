# Colors, icons and CSS

```ts api
export interface Brisa { readonly theme: Theme }
export interface Theme {
  readonly current: State<{ id: string; dark: boolean }>;
  /** A theme for the whole window. It takes from `base` what it does not say. */
  add(theme: { id: string; name: string; base: "darcula" | "dark" | "light"; colors: Record<string, string>; code?: Record<string, string> }): Off;
  /** Colors of the code only: a scheme, as in the schemes folder. */
  addScheme(id: string, scheme: Record<string, unknown>): Off;
  /** Icons of files and folders, by pattern. */
  addIcons(icons: Record<string, Icon>): Off;
  /** Changes one of Brisa's icons, by name. */
  replaceIcon(name: string, icon: Icon): Off;
  /** CSS for the whole window. */
  css(css: string): Off;
  color(name: string): string;
}
```

```rust api
impl Brisa { pub fn theme(&self) -> Theme; }
impl Theme {
    pub fn dark(&self) -> bool;
    pub fn on_change(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off;
    pub fn add(&self, id: &str, name: &str, base: &str, colors: &[(&str, &str)]) -> Result<Off>;
    pub fn add_scheme(&self, id: &str, scheme: Value) -> Result<Off>;
    pub fn add_icons(&self, icons: &[(&str, &str)]) -> Off;
    pub fn replace_icon(&self, name: &str, icon: &str) -> Off;
    pub fn css(&self, css: &str) -> Off;
    pub fn color(&self, name: &str) -> String;
}
```

## Colors

Use these instead of fixed ones, so that every theme works. They are the CSS variables of [tokens.css](https://github.com/pagoru/brisa/blob/master/app/client/tokens.css), without the dashes.

| Name | For |
| --- | --- |
| `window`, `island`, `raised`, `border`, `hover` | What is behind |
| `text`, `text-strong`, `text-dim` | Text |
| `accent`, `selection`, `error` | What stands out |
| `vcs-added`, `vcs-modified`, `vcs-untracked` | Git |
| `syn-keyword`, `syn-string`, `syn-function`, … | Code |
| `chart-1` to `chart-7` | Charts, in this order |
| `ansi-red`, `ansi-green`, … | Terminals |

`css` reaches everything in the window. Class names of Brisa are not part of the API and can change with any version: use the `css` of a [panel change](panels-change.md) or a slot when they do the job.

## A theme without code

Colors, schemes, icons and templates need no program: put them in `plugin.json`.

```json
{
  "id": "night-sea",
  "name": "Night Sea",
  "version": "1.0.0",
  "brisa": "1",
  "about": "A dark blue theme",
  "themes": [{ "id": "night-sea", "name": "Night Sea", "base": "dark", "colors": { "window": "#0b1622", "island": "#10202f", "accent": "#4fb3d9" } }]
}
```
