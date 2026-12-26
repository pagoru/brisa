import { ROOT, reset } from "./ipc";
import "../main";
import { startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { openEditor } from "../project";
const w = window as any;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const CASES: Record<string, { file: string; name: string; config: string; hover?: boolean }> = {
  exact: { file: "api/src/backup.ts", name: "@std/fs", config: "api/deno.json" },
  choice: { file: "api/src/server.ts", name: "hono", config: "api/deno.json" },
  node: { file: "web/src/server.ts", name: "express", config: "web/package.json" },
  typo: { file: "web/src/dates.ts", name: "date-fnss", config: "web/package.json" },
  listed: { file: "web/src/user.ts", name: "zod", config: "web/package.json" },
  error: { file: "api/src/backup.ts", name: "@std/fs", config: "api/deno.json", hover: true },
};
const views = () => [...document.querySelectorAll<HTMLElement>(".cm-editor")].map((e) => EditorView.findFromDOM(e)!).filter((v) => v?.dom.offsetParent);
const open = (file: string) => { openEditor(w.dock, `${ROOT}/${file}`); return w.dock.getPanel(`${ROOT}/${file}`); };
let turn = 0;
async function play(id: string) {
  const mine = ++turn, over = () => mine !== turn;
  const { file, name, config, hover } = CASES[id];
  // A clean start: the files as they were, and only the two of this case open.
  for (const p of [...w.dock.panels]) if (p.id.startsWith(ROOT)) w.dock.removePanel(p);
  reset();
  await pause(150);
  if (over()) return;
  open(file);
  await pause(250);
  if (over()) return;
  open(config);
  const left = w.dock.getPanel(`${ROOT}/${file}`), right = w.dock.getPanel(`${ROOT}/${config}`);
  right.api.moveTo({ group: left.group, position: "right" });
  await pause(150);
  if (over()) return;
  const tree = w.dock.panels.find((p: any) => !p.id.startsWith(ROOT));
  tree?.api.setSize({ width: 230 });
  right.api.setSize({ width: Math.round((left.api.width + right.api.width) * 0.4) });
  left.api.setActive();
  // The red line comes after the check of the file.
  for (let i = 0; i < 60 && !document.querySelector(".cm-lintRange-error"); i++) await pause(100);
  await pause(500);
  const view = views().find((v) => v.state.doc.toString().includes(`"${name}"`) && v.state.doc.toString().startsWith("import"));
  if (over() || !view) return;
  const at = view.state.doc.toString().indexOf(`"${name}"`) + 1;
  view.focus();
  view.dispatch({ selection: { anchor: hover ? view.state.doc.length : at + name.length } });
  if (!hover) return void startCompletion(view);
  const box = view.coordsAtPos(at + 3)!, target = view.domAtPos(at + 3).node.parentElement!;
  for (const x of [0, 1]) target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: box.left + x, clientY: (box.top + box.bottom) / 2 }));
}
addEventListener("message", ({ data }) => data?.play && CASES[data.play] && void play(data.play));
const start = setInterval(() => {
  if (!w.dock) return;
  clearInterval(start);
  setTimeout(() => {
    for (const p of [...w.dock.panels]) if (/^(tasks|terminal)/.test(p.view.contentComponent)) w.dock.removePanel(p);
    parent !== window && parent.postMessage({ ready: true }, "*");
  }, 300);
}, 50);
