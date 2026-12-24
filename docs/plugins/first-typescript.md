# A plugin in TypeScript

Bookmarks: F11 marks a line, a panel lists the marks, and files with marks get a star.

## Make it

Settings > Plugins > Yours > New Plugin, or in a terminal:

```sh
brisa plugin new bookmarks --typescript
```

That makes a folder with two files in your [plugins folder](develop.md), opens it, and turns the plugin on. `plugin.json`:

```json
{
  "id": "bookmarks",
  "name": "Bookmarks",
  "version": "1.0.0",
  "brisa": "1",
  "about": "Mark lines and find them again",
  "icon": "star",
  "main": "src/main.tsx",
  "requires": { "editor": "1" },
  "optional": { "project": "1" },
  "permissions": { "files": "read" },
  "changes": {
    "editor": "A star beside each marked line",
    "project": "A star on files with marks"
  }
}
```

`src/main.tsx`:

```tsx
import { Empty, List, plugin, Row, useValue } from "@brisa/api";

type Mark = { path: string; line: number; text: string };

export default plugin((brisa) => {
  // Kept for each project, and everything that reads it draws again when it changes.
  const marks = brisa.storage.state<Mark[]>("marks", []);

  brisa.commands.add({
    id: "toggle",
    title: "Toggle Bookmark",
    keys: "F11",
    run: () => {
      const file = brisa.editor.active();
      if (!file) return;
      const { path, cursor } = file;
      const others = marks.get().filter((m) => m.path !== path || m.line !== cursor.line);
      const isNew = others.length === marks.get().length;
      marks.set(isNew ? [...others, { path, line: cursor.line, text: file.line(cursor.line).trim() }] : others);
    },
  });

  // A star beside each marked line.
  brisa.editor.marks((file) =>
    marks.get().filter((m) => m.path === file.path).map((m) => ({ line: m.line, gutter: "star" }))
  );

  // And one beside each file of the Project panel that has any.
  brisa.panels.change("project", {
    row: (row) => marks.get().some((m) => m.path === row.id) ? { end: "★" } : undefined,
  });

  brisa.panels.add({
    id: "bookmarks",
    title: "Bookmarks",
    icon: "star",
    render: () => {
      const all = useValue(marks);
      if (!all.length) return <Empty>Press F11 on a line to mark it</Empty>;
      return (
        <List>
          {all.map((m) => (
            <Row key={m.path + m.line} hint={`${m.path}:${m.line}`} onClick={() => brisa.editor.open(m.path, { line: m.line })}>
              {m.text}
            </Row>
          ))}
        </List>
      );
    },
  });
});
```

It is there without saving, and changes [as you type](develop.md).

- `@brisa/api`, `react` and `@codemirror/*` come from Brisa and are not part of the plugin. Other packages are named in `deno.json` as usual and end up inside it.
- To share it: [publish.md](publish.md).

## When it grows

Brisa has no classes, and plugins do not need them. A factory function keeps its state in a closure and gives back what others may use:

```tsx
import type { Brisa } from "@brisa/api";

export const createCounter = ({ storage, dialogs }: Brisa) => {
  let shown = 0;
  const total = storage.state("total", 0);

  const add = () => total.update((now) => now + 1);
  const show = () => {
    shown += 1;
    dialogs.toast(`${total.get()} in total, asked ${shown} times`);
  };

  return { add, show };
};
```

`const { add, show } = createCounter(brisa)` then goes inside `plugin`.
