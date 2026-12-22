import { settleEditors } from "../temp";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuAt } from "../git/popups";
import { watchJobs } from "../jobs";
import { killPty, prepareToolchain, readyPty, resizePty, spawnPty, writePty } from "../backend";
import { linksIn, watchOutput } from "../preview/servers";
import { placed } from "../php/container";
import { takeCommand, useProject } from "../project";
import { fontStack } from "../settings/apply";
import { onSettings, setting } from "../settings/store";
import { apply, finish, newRun, type Run, runStream } from "../workflowRun";
import { closeRun, failedJobs, onlyJobs, plans, registerControls, rerunWorkflow, setRunData, setWorkflowStatus, stopWorkflow } from "../workflows";
import { lastTarget } from "../typing";
import { RunBar, RunSteps } from "./RunView";
import { handle } from "./terminalOutput";
import { terminalMenu } from "./terminalMenu";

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
  const [run, setRun] = useState<Run>();
  const [steps, setSteps] = useState(true);
  const [menu, setMenu] = useState<MenuAt>();
  const focus = useRef(() => {});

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

    // Taken before xterm and the web view see it. A program that uses the mouse keeps the right button,
    // unless Shift is held or text is selected.
    const openMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (term.modes.mouseTrackingMode !== "none" && !e.shiftKey && !term.hasSelection()) return;
      setMenu({ x: e.clientX, y: e.clientY, items: terminalMenu(term) });
    };
    const element = host.current!;
    element.addEventListener("contextmenu", openMenu, true);
    focus.current = () => term.focus();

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

    // A workflow run's output also fills the steps view, which shows once a job starts.
    let current: Run | undefined;
    let shown = false;
    let redraw: ReturnType<typeof setTimeout> | undefined;
    // Many lines can arrive at once, so the view is redrawn at most ten times a second.
    const publish = () =>
      (redraw ??= setTimeout(() => {
        redraw = undefined;
        if (!current?.jobs.some((job) => job.key)) return;
        setRun({ ...current });
        setRunData(root, api.id, current);
      }, 100));
    const show = runStream({
      start() {
        const only = onlyJobs(api.id);
        current = newRun((plans.get(api.id) ?? []).filter((p) => !only || only.includes(p.id)), Date.now());
        shown = false;
        setRun(undefined);
        setWorkflowStatus(root, api.id, "running");
        setRunData(root, api.id, current);
      },
      event(event) {
        apply(current!, event, Date.now());
        if (!shown && event.jobID) {
          shown = true;
          setSteps(true);
        }
        publish();
      },
      end(mark) {
        finish(current!, mark, Date.now());
        setWorkflowStatus(root, api.id, current!.state);
        setRunData(root, api.id, current!);
        publish();
      },
    });
    // Ctrl+C reaches whatever runs in the shell, and the shell stays for another run.
    const unregister = registerControls(root, api.id, {
      send: (text) => void settleEditors(root).then(() => writePty(id, `${text}\r`)),
      interrupt: () => void writePty(id, "\x03"),
      failedJobs: () => [...new Set(current?.jobs.filter((j) => j.state === "failure").map((j) => j.id))],
    });

    // A task is typed into the shell, so Ctrl+C stops it and the shell stays for another run.
    const command = takeCommand(api.id);
    let prompted = () => {};
    const prompt = new Promise<void>((done) => (prompted = done));
    const findServers = watchOutput(root, api.id);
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
        if (!data.length) term.write("\r\n[process exited]\r\n");
        else handle(() => void readyPty(id), (done) => {
          findServers(data);
          term.write(show(data), done);
        }, () => !!host.current?.contains(lastTarget() as Node | null));
        prompted();
      });
      // Closed while it was starting.
      if (closed) killPty(id);
    });
    spawned.catch((e) => term.write(String(e)));
    if (command) {
      const typed = settleEditors(root).then(() => placed(root, cwd, command)).catch((e) => (note(`\r\n${e}`), undefined));
      Promise.all([typed, spawned, prompt]).then(([text]) => (text ? writePty(id, `${text}\r`) : undefined), () => {});
    }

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
      element.removeEventListener("contextmenu", openMenu, true);
      setMenu(undefined);
      unwatch();
      unregister();
      // The run and its result stay in the history; one still going ends as stopped.
      closeRun(root, api.id, current);
      clearTimeout(redraw);
      unfollow();
      active.dispose();
      resize.disconnect();
      term.dispose();
      killPty(id);
    };
  }, [root]);

  // The terminal stays underneath the steps, so it keeps its size and its output.
  return (
    <div className="fill run-card">
      {run && <RunBar
          run={run}
          steps={steps}
          onSteps={setSteps}
          onStop={() => void stopWorkflow(root, api.id)}
          onRerun={() => void rerunWorkflow(root, api.id)}
          onRerunFailed={() => void rerunWorkflow(root, api.id, failedJobs(root, api.id))}
          failed={run.jobs.some((j) => j.state === "failure")}
        />}
      <div className="run-body">
        <div ref={host} className="fill terminal" />
        {run && steps && <RunSteps key={run.started} run={run} />}
      </div>
      {menu && (
        <ContextMenu
          at={menu}
          onClose={() => {
            setMenu(undefined);
            focus.current();
          }}
        />
      )}
    </div>
  );
}
