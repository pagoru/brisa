/** What New Plugin starts from. */

export const STARTS = {
  panel: "A new panel",
  change: "A change to a panel",
  command: "A command",
  colors: "Colors",
  empty: "Empty",
} as const;
export type Start = keyof typeof STARTS;
export const LANGUAGES = { ts: "TypeScript", rust: "Rust", both: "Both" } as const;
export type Written = keyof typeof LANGUAGES;

const code: Record<Start, string> = {
  panel: `import { Button, Empty, List, plugin, Row, Toolbar, useValue } from "@brisa/api";

export default plugin((brisa) => {
  // Kept for each project, also when this file changes.
  const notes = brisa.storage.state<string[]>("notes", []);

  const add = async () => {
    const text = await brisa.dialogs.prompt({ title: "New note", ok: "Add" });
    if (text) notes.update((all) => [...all, text]);
  };

  const Notes = () => {
    const all = useValue(notes);
    return (
      <>
        <Toolbar>
          <Button main onClick={add}>Add Note</Button>
        </Toolbar>
        {all.length ? <List>{all.map((note, at) => <Row key={at}>{note}</Row>)}</List> : <Empty>No notes yet</Empty>}
      </>
    );
  };

  brisa.panels.add({ id: "PLUGIN", title: "NAME", icon: "star", render: () => <Notes /> });
});
`,
  change: `import { Notice, plugin } from "@brisa/api";
import type { Mark } from "@brisa/api";

export default plugin((brisa) => {
  // How rows of the Project panel look.
  brisa.panels.change("project", {
    before: () => <Notice tone="warning">Releases go out on Thursday</Notice>,
    row: (row) => row.label.endsWith(".test.ts") ? { tone: "good", end: "test" } : undefined,
  });

  // After each line of the code that is too long.
  const LIMIT = 100;
  brisa.editor.marks((file) => {
    const long: Mark[] = [];
    for (let line = 1; line <= file.lineCount; line++) {
      const { length } = file.line(line);
      if (length > LIMIT) long.push({ line, tone: "warning", after: \`\${length} characters\` });
    }
    return long;
  });
});
`,
  command: `import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.commands.add({
    id: "count",
    title: "Count Words",
    keys: "Mod-Shift-U",
    run: () => {
      const file = brisa.editor.active();
      if (!file) return;
      const words = file.text().split(/\\s+/).filter(Boolean).length;
      brisa.dialogs.toast(\`\${words} words in \${file.path}\`, { tone: "good" });
    },
  });
});
`,
  colors: `import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.theme.add({
    id: "PLUGIN",
    name: "NAME",
    base: "dark",
    colors: { window: "#0b1622", island: "#10202f", raised: "#1a3044", accent: "#3f9cc4", selection: "#1d4a66" },
  });
});
`,
  empty: `import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.log("Hello from", brisa.project.name);
});
`,
};

const RUST = `use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    brisa.panels().add(
        Panel::new("PLUGIN", "NAME").render(|_| ui::text("Hello from Rust")),
    )?;
    Ok(())
}
`;
/** The Rust half of a plugin that has both: TypeScript asks it. */
const HALF = `use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    brisa.answer("double", |number: f64| Ok(number * 2.0));
    Ok(())
}
`;
const BOTH = `import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.commands.add({
    id: "double",
    title: "Ask Rust",
    run: async () => {
      const answer = await brisa.call<number>("double", 21);
      brisa.dialogs.toast(\`Rust says \${answer}\`, { tone: "good" });
    },
  });
});
`;

/** An id for a name, that is not one of `taken`. */
export function idFor(name: string, taken: (id: string) => boolean) {
  const plain = name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "my-plugin";
  for (let at = 1; ; at++) {
    const id = at === 1 ? plain : `${plain}-${at}`;
    if (!taken(id)) return id;
  }
}

/** The files of a new plugin, by their path in its folder, and the one to open. */
export function freshPlugin(id: string, name: string, written: Written, start: Start): { main: string; files: Record<string, string> } {
  // The name goes into strings of the code.
  const quoted = JSON.stringify(name).slice(1, -1);
  const fill = (text: string) => text.replaceAll("PLUGIN", id).replaceAll("NAME", quoted);
  const ts = written !== "rust", rust = written !== "ts";
  const manifest = {
    id, name, version: "1.0.0", about: `${name}, a plugin of yours`.slice(0, 80), icon: "star", brisa: "1",
    ...(ts && { main: "src/main.tsx" }), ...(rust && { core: "core" }), permissions: { files: "read" },
  };
  return {
    main: ts ? "src/main.tsx" : "core/src/lib.rs",
    files: {
      "plugin.json": `${JSON.stringify(manifest, null, 2)}\n`,
      ...(ts && { "src/main.tsx": fill(rust ? BOTH : code[start]) }),
      ...(rust && {
        "core/src/lib.rs": fill(ts ? HALF : RUST),
        "core/Cargo.toml": `[package]\nname = "${id}"\nversion = "1.0.0"\nedition = "2024"\n\n[lib]\ncrate-type = ["cdylib"]\n\n[dependencies]\nbrisa-api = "1"\nserde = { version = "1", features = ["derive"] }\nserde_json = "1"\n`,
      }),
      "README.md": `# ${name}\n`,
      "CHANGELOG.md": "# Changes\n\n## 1.0.0\n\nThe first version.\n",
    },
  };
}
