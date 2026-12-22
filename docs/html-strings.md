# HTML inside strings

HTML in a TypeScript, JavaScript, PHP or Rust string works as in an HTML file, with `"`, `'`, `` ` ``, heredocs and raw strings: `'<b>You receive</b>'`.

- **Colors**: tags, attributes, values, comments, `style` attributes, `<style>` and `<script>`. The text between tags has the color of plain text.
- **Completion**: tags, attributes, their values, closing tags, and CSS values in a `style`. It opens while typing `<b`. Right after a lone `<`, Ctrl+Space opens it. In TypeScript and JavaScript, `class="…"` offers [class names](class-names.md).
- **Closing tags**: `>` after `<b` adds `</b>`, `</` completes the name, `/` after `<br` makes `<br />`, and `=` after an attribute adds the quotes.
- **Tag pairs**: both tags are marked at the cursor, and the cursor on a name shows what the tag is.

What Brisa inserts never ends the string: inside `"…"` a value gets `'…'`, and a quote opened as `\"` closes as `\"`.

## What counts as HTML

A string with one of these, using a known tag or a custom element (`my-app`):

- A tag that is closed, or a closing tag alone (`</div>`).
- A tag with attributes: `<a href="…`.
- `<br/>`, a comment or a doctype.
- An open tag alone, for names that are seldom anything else: `<div>`, `<b>`, `<ul>`.

So `a < b`, `Array<string>`, `List<p>`, `<Button>` and `cp <source> <output>` stay strings. A string that is [SQL](editor.md#sql-inside-strings) stays SQL.

Interpolations (`${id}`, `$id`, Rust's `{}`) and escapes keep their own colors. Strings inside an interpolation are read too, such as a `<li>` in the `map` of a `<ul>`.

`editor.htmlInStrings` turns it all off.

## Speed

Only strings on screen are read, and unchanged ones are kept. In a long page only the changed part is read again. If a pass still takes over 8 ms, the colors wait for a 200 ms pause in typing.

## Gaps

- HTML joined from several strings is read one string at a time.
- Strings written as a JSX attribute (`title="<b>x</b>"`) stay plain.
- CSS property names do not complete in a `style` attribute, as in HTML files.

## Code

In `app/client/editor/`: `hostStrings.ts` (finds strings, shared with SQL), `htmlText.ts` (detection), `htmlStrings.ts` (colors, completion and typing, without an editor), `html.ts` (editor). Test: `htmlStrings.test.ts`.
