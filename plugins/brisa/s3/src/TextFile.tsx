/** A text file of a bucket, edited in place. Saving it uploads it. */
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { choose } from "@brisa/parts/dialog";
import { baseActions } from "@brisa/parts/editor/keymap";
import { languageFor } from "@brisa/parts/editor/language";
import { darcula } from "@brisa/parts/editor/theme";
import { failure, said } from "@brisa/parts/database/format";
import { setting } from "@brisa/parts/settings/store";
import { preview, write, type Connection } from "./api";
import { nameOf } from "./format";
import { changed, fail, lockOf } from "./use";

export function TextFile({ c, bucket, name, onDirty, onClose }: { c: Connection; bucket: string; name: string; onDirty: (dirty: boolean) => void; onClose: () => void }) {
  const place = useRef<HTMLDivElement>(null), view = useRef<EditorView>(undefined), save = useRef(() => {});
  const old = useRef({ text: "", etag: "" });
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const lock = lockOf(c);
  const mark = (now: boolean) => (setDirty(now), onDirty(now));
  const read = async () => {
    const p = await preview(c.id, bucket, name);
    if (p.kind !== "text") throw { kind: "message", message: "It is not text." };
    return (old.current = p);
  };
  useEffect(() => {
    let gone = false;
    void read().then(({ text }) => {
      if (gone) return;
      const grammar = new Compartment();
      const editor = view.current = new EditorView({ parent: place.current!, state: EditorState.create({ doc: text, extensions: [
        Prec.highest(keymap.of([{ key: "Mod-s", run: () => (save.current(), true) }])),
        baseActions, basicSetup, darcula(name), grammar.of([]), EditorState.readOnly.of(!!lock),
        EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
        EditorView.updateListener.of((u) => u.docChanged && mark(u.state.doc.toString() !== old.current.text)),
      ] }) });
      editor.focus();
      void languageFor(nameOf(name))?.then((l) => !gone && editor.dispatch({ effects: grammar.reconfigure(l) }));
    }, (e) => !gone && setError(said(failure(e))));
    return () => { gone = true; onDirty(false); view.current?.destroy(); };
  }, []);
  const put = (text: string) => view.current!.dispatch({ changes: { from: 0, to: view.current!.state.doc.length, insert: text } });
  save.current = async () => {
    const text = view.current?.state.doc.toString();
    if (text === undefined || text === old.current.text || busy || lock) return;
    setBusy(true);
    try {
      await write(c.id, bucket, name, text, old.current.etag).catch(async (e) => {
        if ((e as { kind?: string })?.kind !== "changed") throw e;
        const answer = await choose(`${nameOf(name)} changed in the bucket after you opened it.`, { title: "Save", kind: "warning" }, ["Cancel", "Read Theirs", "Save Mine"], "Cancel");
        if (answer === "Save Mine") return write(c.id, bucket, name, text);
        if (answer === "Read Theirs") put((await read()).text);
        throw undefined;
      });
      await read();
      mark(view.current!.state.doc.toString() !== old.current.text);
      changed(c.id);
    } catch (e) {
      if (e) fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="s3-text">
      <div className="db-bar">
        <span className="hint db-cut">{lock || (dirty ? "Not saved. Saving uploads it." : "As it is in the bucket")}</span><span className="db-gap" />
        <button disabled={!dirty || busy} onClick={() => put(old.current.text)}>Discard</button>
        <button className="main" disabled={!dirty || busy} onClick={() => save.current()}>{busy ? "Uploading…" : "Save"}</button>
        <button disabled={dirty} title={dirty ? "Save or discard first" : undefined} onClick={onClose}>Close</button>
      </div>
      {error && <div className="db-error">{error}</div>}
      <div className="s3-code" ref={place} />
    </div>
  );
}
