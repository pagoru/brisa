/** Settles one conflicted file: the two sides at the edges, the editable result between them. */
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { Compartment, EditorState, type Extension, Text, Transaction } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useReducer, useRef } from "react";
import { createPortal } from "react-dom";
import { ask } from "@brisa/parts/dialog";
import { actionKeymap } from "@brisa/parts/editor/actions";
import { findInFile } from "@brisa/parts/editor/find";
import { nameColors } from "@brisa/parts/editor/roles";
import { baseActions } from "@brisa/parts/editor/keymap";
import { languageFor } from "@brisa/parts/editor/language";
import { darcula } from "@brisa/parts/editor/theme";
import { yamlColors } from "@brisa/parts/editor/yamlColors";
import { fileIcon, icons } from "@brisa/parts/icons";
import { activeBindings } from "@brisa/parts/keymap";
import { K, MAC } from "@brisa/parts/keys";
import { baseName } from "@brisa/parts/project";
import { setting } from "@brisa/parts/settings/store";
import { merge3, prepare, type Side, type Versions } from "./merge3";
import { glyph, Links, take } from "./MergeLinks";
import { follow, type Views } from "./mergeScroll";
import { acceptAll, decide, marks, type Op, paint, plain, setMarks, settled, start, undoMarks } from "./mergeState";
import "./merge.css";

type Props = {
  /** Relative to the repository. */
  path: string;
  versions: Versions;
  /** Headings of the outer columns. */
  left: string;
  right: string;
  /** Moves between files, in the title bar. */
  files?: ReactNode;
  /** Another file is on top. This one keeps its text, decisions and scroll. */
  hidden: boolean;
  /** Whether closing would lose something. */
  onEdited: (edited: boolean) => void;
  /** Saves the result. Closing the view is up to the caller, so a failed save loses nothing. */
  onApply: (text: string) => Promise<unknown>;
  onClose: () => void;
};

const up = glyph("M8 13V3.5M4 7.2l4-4 4 4");
const down = glyph("M8 3v9.5M4 8.8l4 4 4-4");

const sides = ({ left, right }: Views) => ({ left: left.state.doc, right: right.state.doc });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function MergeDialog({ path, versions, left, right, files, hidden, onEdited, onApply, onClose }: Props) {
  const hosts = { left: useRef<HTMLDivElement>(null), center: useRef<HTMLDivElement>(null), right: useRef<HTMLDivElement>(null) };
  const ref = useRef<Views>(undefined);
  const texts = useMemo(() => prepare(versions), []);
  const busy = useRef(false);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const lines = (text: string) => text.split("\n");
    const regions = merge3(lines(texts.base), lines(texts.left), lines(texts.right), versions.base !== null);
    const ancestor = Text.of(lines(texts.base));
    const language = new Compartment();
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(redraw);
    };
    let scrolled: (view: EditorView) => void = () => {};
    const shared = [
      lineNumbers(),
      darcula(path),
      language.of([]),
      nameColors(path),
      /\.ya?ml$/i.test(path) ? yamlColors : [],
      baseActions,
      actionKeymap(activeBindings(), MAC),
      findInFile,
      EditorState.tabSize.of(setting("editor.tabSize")),
      EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
      marks,
      EditorView.updateListener.of((u) => (u.docChanged || u.geometryChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setMarks)))) && later()),
      EditorView.domEventHandlers({ scroll: (_, view) => (scrolled(view), later()) }),
    ];
    const make = (parent: HTMLElement, text: string, key: "base" | Side, extensions: Extension) => {
      const state = EditorState.create({ doc: text, extensions: [shared, extensions] });
      return new EditorView({ parent, state: state.update({ effects: setMarks.of(start(regions, state.doc, key)), annotations: Transaction.addToHistory.of(false) }).state });
    };
    const reading = (side: Side) => [EditorState.readOnly.of(true), EditorView.editable.of(false), paint(side, ancestor)];
    const views: Views = {
      left: make(hosts.left.current!, texts.left, "left", reading("left")),
      right: make(hosts.right.current!, texts.right, "right", reading("right")),
      center: make(hosts.center.current!, texts.base, "base", [
        paint(),
        undoMarks,
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        keymap.of([
          { key: "F7", run: () => (go(1, false), true), shift: () => (go(-1, false), true) },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        // The side columns dim what was decided, whether by a button, an undo or a redo.
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onEdited(!u.state.doc.eq(ancestor));
          const now = u.state.field(marks);
          if (now === u.startState.field(marks)) return;
          for (const side of ["left", "right"] as const) {
            const own = views[side].state.field(marks);
            if (own.some((m, i) => m.left !== now[i].left || m.right !== now[i].right)) {
              views[side].dispatch({ effects: setMarks.of(own.map((m, i) => ({ ...m, left: now[i].left, right: now[i].right }))) });
            }
          }
        }),
      ]),
    };
    ref.current = views;
    scrolled = follow(views);
    languageFor(baseName(path))?.then((support) => {
      if (ref.current === views) Object.values(views).forEach((v) => v.dispatch({ effects: language.reconfigure(support) }));
    }, () => {});
    const resized = new ResizeObserver(later);
    resized.observe(hosts.center.current!);
    views.center.focus();
    redraw();
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      Object.values(views).forEach((v) => v.destroy());
      ref.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!hidden) ref.current!.center.focus();
  }, [hidden]);

  const views = ref.current;
  const list = views?.center.state.field(marks) ?? [];
  const open = list.filter((m) => !settled(m));
  const conflicts = open.filter((m) => m.region.source === "conflict").length;
  const changes = open.length - conflicts;
  const run = (ops: Op[]) => {
    if (!views || !ops.length) return;
    views.center.dispatch(decide(views.center.state, sides(views), ops));
    views.center.focus();
  };
  const accept = (side: Side) => views?.center.dispatch(acceptAll(views.center.state, sides(views), side));
  /** To the next open change after the caret, starting over at the end. */
  function go(step: 1 | -1, onlyConflicts: boolean) {
    const view = ref.current!.center;
    const places = view.state.field(marks).filter((m) => !settled(m) && (!onlyConflicts || m.region.source === "conflict")).map((m) => m.from);
    if (!places.length) return;
    const { head } = view.state.selection.main;
    const at = step === 1 ? places.find((p) => p > head) ?? places[0] : places.filter((p) => p < head).at(-1) ?? places.at(-1)!;
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
    view.focus();
  }
  // Escape in the find bar only closes the bar.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest(".cm-panels")) onClose();
  };
  const apply = async () => {
    if (open.length) {
      const what = [changes && plural(changes, "change"), conflicts && plural(conflicts, "conflict")].filter(Boolean).join(" and ");
      const sure = await ask(`${what} ${open.length === 1 ? "is" : "are"} not decided yet. There, the result keeps the text shown in the middle column. Save and stage the file anyway?`, { title: "Unresolved changes", kind: "warning", okLabel: "Apply Anyway" });
      if (!sure) return;
    }
    if (busy.current) return;
    busy.current = true;
    await onApply(texts.restore(ref.current!.center.state.doc.toString()));
    busy.current = false;
  };

  const head = (icon: ReactNode, label: string, hint: string) => (
    <div className="merge-head" title={`${label} ${hint}`}>{icon}<strong>{label}</strong><span className="hint">{hint}</span></div>
  );
  const none = (sides: Side[]) => !plain(list, sides).length;

  return createPortal(
    <div className="scrim merge-scrim" style={{ visibility: hidden ? "hidden" : undefined }}>
      <div className="dialog merge" role="dialog" aria-label={`Merge ${path}`} onKeyDown={onKey}>
        <div className="merge-title">
          {fileIcon(baseName(path))}
          <strong>Merge {baseName(path)}</strong>
          <span className="hint">{path}</span>
          {files}
          <button className="merge-icon" title="Close" onClick={onClose}>{icons.close}</button>
        </div>
        <div className="git-bar merge-bar">
          <span className="hint">Change</span>
          <button className="merge-icon" title={K("Previous change (⇧F7)")} disabled={!open.length} onClick={() => go(-1, false)}>{up}</button>
          <button className="merge-icon" title="Next change (F7)" disabled={!open.length} onClick={() => go(1, false)}>{down}</button>
          <span className="hint">Conflict</span>
          <button className="merge-icon" title="Previous conflict" disabled={!conflicts} onClick={() => go(-1, true)}>{up}</button>
          <button className="merge-icon" title="Next conflict" disabled={!conflicts} onClick={() => go(1, true)}>{down}</button>
          <span className="merge-rule" />
          <span className="hint">Apply non-conflicting changes</span>
          <button disabled={none(["left"])} onClick={() => run(plain(list, ["left"]))}>{take.left}Left</button>
          <button disabled={none(["left", "right"])} onClick={() => run(plain(list, ["left", "right"]))}>All</button>
          <button disabled={none(["right"])} onClick={() => run(plain(list, ["right"]))}>Right{take.right}</button>
          <span className="git-gap" />
          <span className="merge-count">
            {open.length
              ? <>{plural(changes, "change")}, <span className={conflicts ? "error" : ""}>{plural(conflicts, "conflict")}</span> remaining</>
              : <span className="merge-clear">✓ Everything is resolved</span>}
          </span>
        </div>
        <div className="merge-columns">
          {head(icons.branch, left, "read-only")}
          <div className="merge-head" />
          {head(icons.editor, "Result", "editable")}
          <div className="merge-head" />
          {head(icons.branch, right, "read-only")}
          <div ref={hosts.left} className="merge-pane" />
          {views ? <Links views={views} side="left" run={run} /> : <div />}
          <div ref={hosts.center} className="merge-pane" />
          {views ? <Links views={views} side="right" run={run} /> : <div />}
          <div ref={hosts.right} className="merge-pane last" />
        </div>
        <div className="merge-foot">
          <button className="secondary" title="Replace the whole result with the local version" onClick={() => accept("left")}>Accept Left</button>
          <button className="secondary" title="Replace the whole result with the incoming version" onClick={() => accept("right")}>Accept Right</button>
          <span className="git-gap" />
          <button className="secondary" onClick={onClose}>Cancel</button>
          <button className="primary" title="Save the result and stage the file" onClick={apply}>Apply</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
