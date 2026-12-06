import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef } from "react";
import { killPty, resizePty, spawnPty, writePty } from "../backend";
import { takeCommand, useProject } from "../project";

function theme(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const colors = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  const bright = (c: string) => "bright" + c[0].toUpperCase() + c.slice(1);
  return {
    background: token("island"),
    foreground: token("editor-text"),
    cursor: token("caret"),
    selectionBackground: token("selection"),
    ...Object.fromEntries(colors.map((c) => [c, token(`ansi-${c}`)])),
    ...Object.fromEntries(colors.map((c) => [bright(c), token(`ansi-bright-${c}`)])),
  };
}

export function TerminalCard({ api, params }: IDockviewPanelProps<{ cwd?: string }>) {
  const { root } = useProject();
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = crypto.randomUUID();
    const term = new Terminal({
      fontFamily: "Monaco, monospace",
      fontSize: 12,
      theme: theme(),
      macOptionIsMeta: false,
      scrollback: 10_000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();

    // A task is typed into the shell, so Ctrl+C stops it and the shell stays for another run.
    const command = takeCommand(api.id);
    let prompted = () => {};
    const prompt = new Promise<void>((done) => (prompted = done));
    const spawned = spawnPty(id, params?.cwd ?? root, term.cols, term.rows, (data) => {
      if (data.length) term.write(data);
      else term.write("\r\n[process exited]\r\n");
      prompted();
    });
    spawned.catch((e) => term.write(String(e)));
    if (command) Promise.all([spawned, prompt]).then(() => writePty(id, `${command}\r`), () => {});

    term.onData((data) => writePty(id, data));
    term.onResize(({ cols, rows }) => resizePty(id, cols, rows));
    // Hidden tabs have no size; fitting them would shrink the shell to nothing.
    const resize = new ResizeObserver(() => host.current?.offsetHeight && fit.fit());
    resize.observe(host.current!);
    const active = api.onDidActiveChange((e) => e.isActive && term.focus());
    if (api.isActive) term.focus();

    return () => {
      active.dispose();
      resize.disconnect();
      term.dispose();
      killPty(id);
    };
  }, [root]);

  return <div ref={host} className="fill terminal" />;
}
