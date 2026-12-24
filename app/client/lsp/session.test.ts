/** A whole session against a server made here, behind Tauri's own calls. */
import { Text } from "@codemirror/state";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const settle = () => new Promise((done) => setTimeout(done, 5));

Deno.test({ name: "a language server's life: open, edit, save, crash and close", sanitizeOps: false, sanitizeResources: false }, async () => {
  const scope = globalThis as any;
  const before = { window: scope.window, internals: scope.__TAURI_INTERNALS__, document: scope.document };
  scope.window ??= globalThis;
  // Settings put their colors and sizes on it.
  scope.document ??= { documentElement: { dataset: {}, style: { setProperty: () => {}, removeProperty: () => {} } } };
  let manifests: object[] = [];
  const callbacks = new Map<number, (event: unknown) => void>();
  let heard: any[] = [];
  let starts = 0;
  let stops = 0;
  let started: any;
  let config = "{}";
  let formatting = (_: number) => {};
  let emit = (_: unknown) => {};
  const say = (message: object) => emit({ message: JSON.stringify(message) });
  scope.__TAURI_INTERNALS__ = {
    transformCallback: (callback: (event: unknown) => void) => (callbacks.set(callbacks.size + 1, callback), callbacks.size),
    unregisterCallback: () => {},
    invoke: async (command: string, args: any) => {
      if (command === "find_manifests") return manifests;
      if (command === "read_file") return config;
      if (command === "lsp_stop") stops++;
      if (command === "lsp_start") started = args;
      if (command === "lsp_start") {
        starts++;
        let index = 0;
        emit = (message) => callbacks.get(args.output.id)!({ index: index++, message });
      }
      if (command === "lsp_send") {
        const message = JSON.parse(args.message);
        heard.push(message);
        if (message.method === "initialize") queueMicrotask(() => say({ id: message.id, result: { capabilities: { documentFormattingProvider: true, semanticTokensProvider: { legend: { tokenTypes: ["enum"], tokenModifiers: [] }, full: true } } } }));
        if (message.method === "textDocument/formatting") queueMicrotask(() => formatting(message.id));
        if (message.method === "textDocument/hover") queueMicrotask(() => say({ id: message.id, result: "hi" }));
      }
    },
  };
  const methods = () => heard.map((m) => m.method);
  try {
    const { onNames, onStatus, openFile, savedFile, servedFiles, sessionOf, startServers, statusOf, stopServers } = await import("./session.ts");
    const { serverFor } = await import("./servers.ts");
    const rust = serverFor("/p/a.rs")!;
    let doc = Text.of(["fn a() {}"]);

    // Without a manifest nothing starts, also with a file open.
    const close = openFile("/p", rust, "/p/a.rs", () => doc);
    startServers("/p");
    await settle();
    equal([starts, statusOf("/p", "rust").state], [0, "unused"]);

    // The manifest is added: the server starts and gets the open file.
    manifests = [{ dir: "/p", name: "Cargo.toml", content: "[package]" }];
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: "/p" }));
    await settle();
    equal(starts, 1);
    equal(methods(), ["initialize", "initialized", "textDocument/didOpen"]);
    equal(heard[0].params.initializationOptions.linkedProjects, ["/p/Cargo.toml"]);

    equal(statusOf("/p", "rust"), { state: "running" });

    // A setting of the language restarts it with the new value, and any other one does not.
    const { setSettingsProject } = await import("../settings/store.ts");
    const seen: string[] = [];
    const quiet = onStatus(() => seen.push(statusOf("/p", "rust").state));
    const configure = async (settings: object) => {
      config = JSON.stringify({ settings });
      await setSettingsProject("/p");
      await settle();
    };
    await configure({ "editor.tabSize": 4 });
    equal([starts, stops], [1, 0]);
    heard = [];
    await configure({ "editor.tabSize": 4, "languages.rust.checkCommand": "clippy" });
    equal([starts, stops, started.path], [2, 1, ""]);
    equal(heard.find((m) => m.method === "initialize").params.initializationOptions.check, { command: "clippy" });
    equal(methods().at(-1), "textDocument/didOpen");
    await configure({ "languages.rust.enabled": false });
    equal([starts, stops, statusOf("/p", "rust").state], [2, 2, "off"]);
    await configure({});
    equal([starts, statusOf("/p", "rust").state, seen.includes("starting")], [3, "running", true]);
    quiet();
    starts = 1;
    stops = 0;

    // It tells what names are, and says when it knows more.
    let told = 0;
    const deaf = onNames((root) => void (root === "/p" && told++));
    heard = [];
    say({ id: 99, method: "workspace/semanticTokens/refresh" });
    equal([sessionOf("/p", rust)!.legend?.tokenTypes, told, heard[0]], [["enum"], 1, { jsonrpc: "2.0", id: 99, result: null }]);
    deaf();

    // A question is always about the text on screen.
    heard = [];
    doc = Text.of(["fn b() {}"]);
    equal(await sessionOf("/p", rust)!.ask("/p/a.rs", "textDocument/hover", {}), "hi");
    equal(methods(), ["textDocument/didChange", "textDocument/hover"]);
    equal([heard[0].params.textDocument.version, heard[0].params.contentChanges], [2, [{ text: "fn b() {}" }]]);
    savedFile("/p", "/p/a.rs");
    equal(methods().at(-1), "textDocument/didSave");

    // It formats the text on screen, and says why when the text is broken.
    const { formatWithServer } = await import("./format.ts");
    Object.assign(rust, { isSyntax: (d: { code?: unknown }) => d.code === "P1001" });
    const request = { root: "/p", path: "/p/a.rs", text: "fn b() {}", indent: { tabSize: 4, insertSpaces: true }, asked: true };
    const place = { start: { line: 0, character: 2 }, end: { line: 0, character: 3 } };
    formatting = (id) => say({ id, result: [{ range: place, newText: "  " }] });
    equal(await formatWithServer(rust, request), { text: "fn  b() {}" });
    equal(heard.at(-1).params.options.tabSize, 4);
    equal("missing" in (await formatWithServer(rust, { ...request, range: { from: 0, to: 2 } })), true);
    formatting = (id) => say({ id, result: null });
    equal(await formatWithServer(rust, request), { text: "fn b() {}" });
    doc = Text.of(["fn b( {}"]);
    formatting = (id) => {
      say({ id, result: null });
      setTimeout(() => say({ method: "textDocument/publishDiagnostics", params: { uri: "file:///p/a.rs", diagnostics: [{ range: place, code: "P1001", message: "Unexpected {" }] } }));
    };
    const failed = await formatWithServer(rust, { ...request, text: "fn b( {}" }).catch((e: Error) => e.message);
    equal(failed, "Not formatted: line 1 has a syntax error. Unexpected {");
    formatting = () => {};
    equal(await formatWithServer(rust, { ...request, text: "fn b( {}" }, 5).catch((e: Error) => e.message), "rust-analyzer took too long to format this file.");
    Object.assign(rust, { isSyntax: undefined });

    // Problems of the project's files only.
    const range = { start: { line: 0, character: 3 }, end: { line: 0, character: 4 } };
    for (const uri of ["file:///p/a.rs", "file:///lib/x.rs"]) {
      say({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [{ range, severity: 1, message: "bad" }] } });
    }
    equal(servedFiles("/p"), ["/p/a.rs"]);

    // It crashes: what was asked fails, its problems go, and nothing starts it again by itself.
    const asked = sessionOf("/p", rust)!.ask("/p/a.rs", "slow", {}).catch((e: Error) => e.message);
    await settle();
    emit({ ended: "out of memory" });
    equal(await asked, "out of memory");
    equal(servedFiles("/p"), []);
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: "/p" }));
    await settle();
    equal(starts, 1);

    // Closing the project stops it, and editors that close later ask nothing.
    heard = [];
    await stopServers("/p");
    close();
    equal([stops, heard.length, sessionOf("/p", rust)], [1, 0, undefined]);

    // A server that cannot start says so to whoever asks.
    openFile("/p", rust, "/p/a.rs", () => doc);
    scope.__TAURI_INTERNALS__.invoke = async (command: string) => {
      if (command === "find_manifests") return manifests;
      if (command === "lsp_start") throw "rust-analyzer was not found.";
    };
    startServers("/p");
    await settle();
    const refused = await sessionOf("/p", rust)!.ask("/p/a.rs", "x", {}).catch((e: Error) => e.message);
    if (!String(refused).includes("rustup component add rust-analyzer")) throw new Error(String(refused));
    await stopServers("/p");
  } finally {
    scope.window = before.window;
    scope.document = before.document;
    scope.__TAURI_INTERNALS__ = before.internals;
  }
});
