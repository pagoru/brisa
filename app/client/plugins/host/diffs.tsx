/** Two texts beside each other, in a card of their own. They are not kept: a restart leaves the card without them. */
import { MergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef } from "react";
import { languageFor } from "../../editor/language";
import { darcula } from "../../editor/theme";
import { addCard, editorPosition } from "../../project";
import { COMPONENT } from "./cards";

type Texts = { before: string; after: string; name: string };
const kept = new Map<string, Texts>();

export function showDiff(dock: DockviewApi, title: string, before: string, after: string, name: string) {
  const id = `plugin-diff:${title}`;
  kept.set(id, { before, after, name });
  dock.getPanel(id)?.api.close();
  addCard(dock, { id, component: COMPONENT, title, params: { diff: id, panel: "diff" }, position: editorPosition(dock) });
}

export function Diff({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const texts = kept.get(id);
  useEffect(() => {
    if (!texts) return;
    let view: MergeView | undefined, gone = false;
    void Promise.resolve(languageFor(texts.name)).catch(() => undefined).then((language) => {
      if (gone) return;
      const extensions = [EditorState.readOnly.of(true), EditorView.editable.of(false), lineNumbers(), darcula(texts.name), language ?? []];
      view = new MergeView({ parent: box.current!, a: { doc: texts.before, extensions }, b: { doc: texts.after, extensions }, highlightChanges: true, gutter: true, collapseUnchanged: { margin: 3, minSize: 6 } });
    });
    return () => {
      gone = true;
      view?.destroy();
    };
  }, [texts]);
  return texts ? <div ref={box} className="fill plugin-diff" /> : <div className="center">This comparison is gone. Ask for it again.</div>;
}
