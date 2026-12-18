/** The editor side, with a real worker and an in-memory project behind Tauri. */
import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { namesIn } from "./names.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(JSON.stringify(actual) + " != " + JSON.stringify(expected));
};

Deno.test("PHP completion and navigation in the editor, with and without a server", async () => {
  const scope = globalThis as any;
  const previous = { window: scope.window, document: scope.document, __TAURI_INTERNALS__: scope.__TAURI_INTERNALS__ };
  scope.window ??= globalThis;
  scope.document ??= { documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } } };
  const root = "/shop", path = root + "/view.php", other = root + "/rows.php";
  let disk = "<?php\r\nfunction row() { return ['id' => 1, 'user' => new User()]; }\r\nclass User { public function getName(): string {} }";
  let scans = 0, enabled = true;
  scope.__TAURI_INTERNALS__ = {
    invoke(command: string, args: { path: string }) {
      if (command === "php_index") {
        scans++;
        return Promise.resolve({ changed: [{ path: other, stamp: String(scans), ...namesIn(disk) }], gone: [] });
      }
      if (command === "read_file" && args.path === other) return Promise.resolve(disk);
      if (command === "read_file") return Promise.resolve(JSON.stringify({ settings: { "languages.php.arrayKeys": enabled } }));
      throw Error(command);
    },
  };
  const { buffers } = await import("../../editor/buffers.ts");
  const { forgetArrays } = await import("./service.ts");
  const { keyLocation, withKeys } = await import("./editor.ts");
  const { onSettings, setSettingsProject } = await import("../../settings/store.ts");
  const change = (value: boolean) => new Promise<void>((done) => {
    const stop = onSettings(() => { stop(); done(); });
    enabled = value;
    setSettingsProject(root);
  });
  const complete = async (code: string, server: CompletionResult | null = null) => {
    const pos = code.indexOf("|");
    const state = EditorState.create({ doc: code.replace("|", "") });
    const answer = await withKeys(root, path, async () => server)(new CompletionContext(state, pos, false));
    const insert = (label: string) => {
      const row = answer?.options.find((it) => it.label === label);
      if (!answer || typeof row?.apply !== "function") throw Error("Missing " + label);
      let result = "";
      const view = { state, dispatch: (spec: Parameters<EditorState["update"]>[0]) => result = state.update(spec).state.doc.toString() };
      row.apply(view as unknown as EditorView, row, answer.from, pos);
      return result;
    };
    return { labels: answer?.options.map((it) => it.label), insert, state };
  };
  try {
    const main = "<?php row()['|'];";
    const [keys, members] = await Promise.all([complete(main), complete("<?php row()['user']->|")]);
    equal(keys.labels, ["id", "user"]);
    equal(members.labels, ["getName"]);
    equal(scans, 1);
    equal(keys.insert("id"), "<?php row()['id'];");
    equal((await complete("<?php row()[|];")).insert("user"), "<?php row()['user'];");
    const typed = await complete("<?php row()['i|d'];", { from: 13, options: [{ label: "id" }, { label: "server" }] });
    equal(typed.labels, ["user", "id", "server"]);
    equal(typed.insert("user"), "<?php row()['user'];");
    equal(typed.insert("id"), "<?php row()['id'];");
    const loc = await keyLocation(root, path, { state: typed.state } as EditorView, 14);
    equal(loc, { path: other, line: 2, column: 26 });

    buffers.set(other, { root, text: () => disk.replace("'id'", "'a$\"b'"), apply: async () => {} });
    equal((await complete('<?php row()["|"];')).insert('a$"b'), '<?php row()["a\\$\\"b"];');
    buffers.delete(other);
    disk = disk.replace("'id'", "'fresh'");
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
    equal((await complete(main)).labels, ["fresh", "user"]);
    equal(scans, 2);

    await change(false);
    equal((await complete(main, { from: 13, options: [{ label: "server" }] })).labels, ["server"]);
    equal((await complete(main)).labels, undefined);
    equal(scans, 2);
    await change(true);
    equal((await complete(main)).labels, ["fresh", "user"]);
    equal(scans, 3);
  } finally {
    buffers.delete(other);
    forgetArrays(root);
    Object.assign(scope, previous);
  }
});
