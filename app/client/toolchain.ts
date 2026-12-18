/** The versions pinned in `brisa.json`: downloaded when the project opens, and again when they change. */
import { useEffect, useState } from "react";
import { prepareToolchain, toolchainPins } from "./backend";
import { startTask } from "./background";
import { startTypeScript, stopTypeScript } from "./editor/typescript";
import { startServers } from "./lsp/session";
import { onSettings, setting } from "./settings/store";

/** Starts the project's TypeScript service on its pinned versions. Returns what to show of them. */
export function useToolchain(root: string, onError: (message: string) => void) {
  const [label, setLabel] = useState("");

  useEffect(() => {
    let pins: string | undefined;
    let closed = false;

    const load = async () => {
      const next = await toolchainPins(root);
      if (closed || next === pins) return;
      const changed = pins !== undefined;
      pins = next;
      const task = startTask("Preparing toolchain", { key: `toolchain:${root}`, retry: run });
      const tools = await prepareToolchain(root, (line) => (setLabel(line), task.update({ detail: line }))).then(
        (found) => (found.some((t) => t.error) ? task.fail(found.flatMap((t) => t.error ?? []).join("\n")) : task.done(), found),
        (e) => (task.fail(e), Promise.reject(e)),
      );
      if (closed) return;
      setLabel(tools.map((t) => `${t.name} ${t.version}${t.error ? " (missing)" : ""}`).join(" · "));
      const failed = tools.flatMap((t) => t.error ?? []);
      if (failed.length) onError(failed.join("\n"));
      startServers(root);
      if (setting("languages.typescript.enabled")) await startTypeScript(root);
      if (changed) window.dispatchEvent(new Event("brisa:types"));
    };
    const run = () =>
      load().catch((e) => {
        setLabel("");
        onError(String(e));
      });

    run();
    // Turning the language on or off starts or stops its service, without reopening the project.
    let typescript = setting("languages.typescript.enabled");
    const offSettings = onSettings(() => {
      const now = setting("languages.typescript.enabled");
      if (now === typescript || pins === undefined) return;
      typescript = now;
      if (now) void startTypeScript(root).then(() => window.dispatchEvent(new Event("brisa:types")), (e) => onError(String(e)));
      else void stopTypeScript(root);
    });
    const onChange = (event: Event) => (event as CustomEvent<string>).detail === root && run();
    window.addEventListener("brisa:fs", onChange);
    return () => {
      closed = true;
      offSettings();
      window.removeEventListener("brisa:fs", onChange);
    };
  }, [root]);

  return label;
}
