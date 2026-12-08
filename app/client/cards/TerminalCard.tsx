import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef } from "react";
import { watchJobs } from "../jobs";
import { killPty, prepareToolchain, resizePty, spawnPty, writePty } from "../backend";
import { linksIn, watchOutput } from "../preview/servers";
import { takeCommand, useProject } from "../project";
import { fontStack } from "../settings/apply";
import { onSettings, setting } from "../settings/store";
import { setWorkflowStatus, workflowWatcher } from "../workflows";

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

/** xterm draws on its own, so it needs the font names and not a CSS variable. */
function preferences() {
  const css = getComputedStyle(document.documentElement);
  const fallback = css.getPropertyValue("--font-code-default").trim();
  return {
    fontFamily: fontStack(setting("terminal.fontFamily")).replace("var(--font-code-default)", fallback),
    fontSize: setting("terminal.fontSize"),
    lineHeight: setting("terminal.lineHeight"),
    cursorStyle: setting("terminal.cursorStyle"),
    cursorBlink: setting("terminal.cursorBlink"),
    scrollback: setting("terminal.scrollback"),
    theme: theme(),
  };
}

export function TerminalCard({ api, params }: IDockviewPanelProps<{ cwd?: string }>) {
  const { root, openPreview } = useProject();
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = crypto.randomUUID();
    const unwatch = watchJobs(id, root, api.id);
    const term = new Terminal({
      ...preferences(),
      macOptionIsMeta: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();

    // Local addresses are links, with a click or ⌘/Ctrl + click, into the Web Preview card.
    term.registerLinkProvider({
      provideLinks(y, done) {
        const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
        done(linksIn(line).map(({ start, text, url }) => ({
          text,
          range: { start: { x: start + 1, y }, end: { x: start + text.length, y } },
          activate: () => openPreview(url),
        })));
      },
    });

    // A workflow run says how it went with an escape sequence of its own.
    const workflow = workflowWatcher((status) => setWorkflowStatus(root, api.id, status));
    term.parser.registerOscHandler(7770, (mark) => {
      workflow.mark(mark);
      return true;
    });

    // A task is typed into the shell, so Ctrl+C stops it and the shell stays for another run.
    const command = takeCommand(api.id);
    let prompted = () => {};
    const prompt = new Promise<void>((done) => (prompted = done));
    const findServers = watchOutput(root);
    const cwd = params?.cwd ?? root;
    let closed = false;
    const note = (text: string) => !closed && term.write(`\x1b[2m${text}\x1b[0m\r\n`);
    // Pinned versions are downloaded first. The shell starts even if that fails: their commands then say why.
    const prepared = prepareToolchain(cwd, note).then(
      (tools) => tools.forEach((tool) => tool.error && note(tool.error)),
      (e) => note(String(e)),
    );
    const spawned = prepared.then(async () => {
      if (closed) return;
      await spawnPty(id, cwd, term.cols, term.rows, (data) => {
        findServers(data);
        workflow.output(data);
        if (data.length) term.write(data);
        else term.write("\r\n[process exited]\r\n");
        prompted();
      });
      // Closed while it was starting.
      if (closed) killPty(id);
    });
    spawned.catch((e) => term.write(String(e)));
    if (command) Promise.all([spawned, prompt]).then(() => writePty(id, `${command}\r`), () => {});

    term.onData((data) => writePty(id, data));
    term.onResize(({ cols, rows }) => resizePty(id, cols, rows));
    // Hidden tabs have no size; fitting them would shrink the shell to nothing.
    const resize = new ResizeObserver(() => host.current?.offsetHeight && fit.fit());
    resize.observe(host.current!);
    const unfollow = onSettings(() => {
      Object.assign(term.options, preferences());
      if (host.current?.offsetHeight) fit.fit();
    });
    const active = api.onDidActiveChange((e) => e.isActive && term.focus());
    if (api.isActive) term.focus();

    return () => {
      closed = true;
      unwatch();
      setWorkflowStatus(root, api.id);
      unfollow();
      active.dispose();
      resize.disconnect();
      term.dispose();
      killPty(id);
    };
  }, [root]);

  return <div ref={host} className="fill terminal" />;
}
