import { invoke, onInvoke } from "./invoke.ts";

Deno.test("commands can be followed, though Tauri's own invoke is read-only", async () => {
  // deno-lint-ignore no-explicit-any
  const scope = globalThis as any;
  const before = { window: scope.window, internals: scope.__TAURI_INTERNALS__ };
  scope.window = scope;
  scope.__TAURI_INTERNALS__ = Object.freeze({ invoke: (command: string) => Promise.resolve(`${command}!`) });
  try {
    const seen: string[] = [];
    onInvoke((command) => seen.push(command));
    const answer = await invoke<string>("git_status", { root: "/p" });
    if (answer !== "git_status!" || seen.join() !== "git_status") throw new Error(`${answer} ${seen}`);
  } finally {
    scope.window = before.window;
    scope.__TAURI_INTERNALS__ = before.internals;
  }
});
