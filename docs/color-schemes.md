# Color schemes

The colors of the code, apart from those of the window. Settings > Editor > Color scheme (`editor.colorScheme`). By default the code follows `appearance.theme`.

A scheme applies at once to editors, diffs, code blocks in Markdown, search results and the popups over the code. The rest of the window and terminals keep the theme.

## Your own

**Copy** starts a file from the scheme in use and opens it. **Import…** makes one from a scheme exported by an IntelliJ IDE (Settings > Editor > Color Scheme > ⚙ > Export, `.icls`). Files live in `schemes/` beside [`settings.json`](settings.md#the-file), apply when saved, and travel with [settings sync](sync/README.md). The file's name, without `.json`, is the value of the setting. To remove a scheme, delete its file.

```jsonc
// ~/.config/brisa/schemes/mine.json
{
  "name": "Mine",
  "base": "nord",
  "editor": { "background": "#20242c" },
  "tokens": {
    "keyword": "#ff9e64",
    "comment": { "color": "#7a8394", "italic": true }
  }
}
```

| Entry | Holds |
| --- | --- |
| `name` | What the list shows |
| `base` | Another scheme, Brisa's or yours, that gives what this one leaves out. Darcula if missing |
| `editor` | `background`, `text`, `selection`, `cursor`, `activeLine`, `lineNumbers`, `searchMatch`, `bracket`, `bracketText` |
| `tokens` | `keyword`, `string`, `number`, `comment`, `doc`, `function`, `property`, `type`, `typeParameter`, `tag`, `attribute`, `value`, `punctuation`, `global`, `meta`, `special`, `link`, `heading` |
| `languages` | What a language changes: `"php": { "variable": "#9876aa" }`, for `js` (also TypeScript), `php`, `css`, `html`, `json`, `yaml`, `rust` and `lua`, in editors and diffs |

`tokens` also takes finer kinds: `className`, `variable`, `parameter`, `constant`, `call`, `escape`, `regexp`, `operator`, `bracket`, `docTag`. One left out looks as it does in the themes.

Colors are `#rgb`, `#rrggbb` or `#rrggbbaa`. A token is a color, or an object with any of `color`, `bold` and `italic`. The parts of regular expressions take the colors of similar tokens.

A mistake is reported with its line, in Settings and as a mark in the editor, and the rest of the file applies.

An import keeps the colors and styles above, also those that IntelliJ has for the languages listed. Wavy lines, boxes and kinds not listed are left out.

## The ones that come with Brisa

Darcula, Islands Dark and Islands Light are the themes' own. Cout's theme is by cout970, who works on Brisa. The others are adapted from these projects, all under the MIT license:

| Scheme | Copyright |
| --- | --- |
| [Dracula](https://github.com/dracula/visual-studio-code) | © 2016 Dracula Theme |
| [Nord](https://github.com/nordtheme/nord) | © 2016-present Sven Greb |
| [One Dark](https://github.com/atom/atom/tree/master/packages/one-dark-syntax) | © 2016 GitHub Inc. |
| [Solarized](https://github.com/altercation/solarized) Dark and Light | © 2011 Ethan Schoonover |
| [GitHub Light](https://github.com/primer/github-vscode-theme) | © 2020 Primer |

## Code

`app/client/schemes/`: `scheme.ts` reads a file and turns a scheme into CSS, `bundled.ts` has Brisa's, `icls.ts` imports, `merge.ts` is for sync. With a scheme, the variables of `tokens.css` get other values inside what shows code (`SURFACES`); with the theme's colors no rule is added. `app/core/src/schemes.rs` reads and writes the files.
