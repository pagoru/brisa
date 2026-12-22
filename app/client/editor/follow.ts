/**
 * Cmd/Ctrl turns what can be followed into a link: underlined, with the hand cursor.
 * Also opens the files that stylesheets and asset imports point at.
 */
import { isZip } from "../archive/zip";
import { Prec } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet } from "@codemirror/view";
import { readDir } from "../backend";
import { linksIn } from "../preview/servers";
import { classNameAt } from "./classLinks";
import { candidates, isAsset, isStylesheet, referenceAt } from "./references";
import { isJsonFile } from "./jsonKeys";
import { jsonReference } from "./jsonRefs";
import { leads } from "../lsp/editor";
import { serverFor } from "../lsp/servers";
import { followKey, isTypeScript, resolves, type Location } from "./typescript";

type Options = { root: string; path: string; onNavigate: (to: Location) => void };

const isFile = (path: string) =>
  readDir(path.slice(0, path.lastIndexOf("/")))
    .then((entries) => entries.some((e) => e.path === path && !e.dir), () => false);

export function followLinks({ root, path, onNavigate }: Options) {
  const stylesheet = isStylesheet(path);
  const script = isTypeScript(path);
  const typed = script && !isZip(root);
  const json = isJsonFile(path);
  const server = serverFor(path);

  /** The reference at a position that is opened by its path. */
  const fileAt = (view: EditorView, offset: number) => {
    if (json) return jsonReference(view.state.doc, offset);
    if (!stylesheet && !script) return;
    const line = view.state.doc.lineAt(offset);
    const found = referenceAt(line.text, offset - line.from, stylesheet);
    // Script modules are the type service's job: it knows import maps and packages.
    if (!found || (typed && !isAsset(found.spec))) return;
    return { from: line.from + found.from, to: line.from + found.to, spec: found.spec };
  };

  const find = async (spec: string) => {
    for (const file of candidates(root, path, spec)) if (await isFile(file)) return file;
  };

  /** What would be followed at a position. */
  const linkAt = async (view: EditorView, offset: number) => {
    const line = view.state.doc.lineAt(offset);
    const at = offset - line.from;
    const address = linksIn(line.text).find((l) => at >= l.start && at <= l.start + l.text.length);
    if (address) return { from: line.from + address.start, to: line.from + address.start + address.text.length };
    const name = classNameAt(path, view.state.doc, offset);
    if (name) return { from: name.from, to: name.to };
    const file = fileAt(view, offset);
    if (file) return (await find(file.spec)) ? file : undefined;
    if (server) {
      const word = view.state.wordAt(offset);
      return word && (await leads(root, server, path, view, offset)) ? word : undefined;
    }
    if (!typed) return;
    const module = referenceAt(line.text, at, false);
    const range = module
      ? { from: line.from + module.from, to: line.from + module.to }
      : view.state.wordAt(offset);
    return range && (await resolves(root, path, view, offset)) ? range : undefined;
  };

  const underline = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      /** Where the pointer is, while it is over the text. */
      pointer?: { x: number; y: number };
      /** The range asked about last, so resting on it asks once. */
      asked = "";

      constructor(readonly view: EditorView) {
        window.addEventListener("keydown", this.key);
        window.addEventListener("keyup", this.key);
        window.addEventListener("blur", this.clear);
      }

      key = (event: KeyboardEvent) => (followKey(event) ? this.look() : this.clear());

      move(event: MouseEvent) {
        this.pointer = { x: event.clientX, y: event.clientY };
        if (followKey(event)) this.look();
        else this.clear();
      }

      leave() {
        this.pointer = undefined;
        this.clear();
      }

      look() {
        const offset = this.pointer && this.view.posAtCoords(this.pointer);
        if (offset === undefined || offset === null) return this.clear();
        const word = this.view.state.wordAt(offset);
        const key = word ? `${word.from}-${word.to}` : String(offset);
        if (key === this.asked) return;
        this.clear();
        this.asked = key;
        const doc = this.view.state.doc;
        linkAt(this.view, offset).then((range) => {
          // The pointer, the key or the text may have moved on meanwhile.
          if (!range || this.asked !== key || this.view.state.doc !== doc || range.from === range.to) return;
          this.show(Decoration.set(Decoration.mark({ class: "cm-follow" }).range(range.from, range.to)));
        }, () => {});
      }

      clear = () => {
        this.asked = "";
        if (this.decorations.size) this.show(Decoration.none);
      };

      show(decorations: DecorationSet) {
        this.decorations = decorations;
        // An empty change of state, so the view draws the new decorations.
        this.view.dispatch({});
      }

      update() {}

      destroy() {
        window.removeEventListener("keydown", this.key);
        window.removeEventListener("keyup", this.key);
        window.removeEventListener("blur", this.clear);
        this.asked = "";
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        mousemove(event) {
          this.move(event);
        },
        mouseleave() {
          this.leave();
        },
      },
    },
  );

  const open = Prec.high(EditorView.domEventHandlers({
    mousedown: (event, view) => {
      if (event.button !== 0 || !followKey(event)) return false;
      const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const file = offset === null ? undefined : fileAt(view, offset);
      if (!file) return false;
      event.preventDefault();
      find(file.spec).then((found) => found && onNavigate({ path: found, line: 1, column: 0 }));
      return true;
    },
  }));

  return [underline, open, EditorView.theme({ ".cm-follow, .cm-follow *": { textDecoration: "underline", cursor: "pointer", color: "var(--syn-link)" } })];
}
