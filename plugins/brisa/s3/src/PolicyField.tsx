/** Who may do what: ready-made permissions in plain words, a table to change them, and the policy in JSON for all the rest. */
import { json } from "@codemirror/lang-json";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { baseActions } from "@brisa/parts/editor/keymap";
import { darcula } from "@brisa/parts/editor/theme";
import { Text } from "@brisa/parts/database/Parts";
import { icons } from "@brisa/parts/icons";
import { setting } from "@brisa/parts/settings/store";
import { describe, grantsOf, policyOf, recipeOf, recipes, rightsIn, type Grant } from "./rights";

const WAYS = [["read", "Read"], ["write", "Write"], ["remove", "Delete"]] as const;

/** Edits a policy: with the table while it can say it, else as text. */
export function PolicyField({ text, buckets, locked, onChange }: { text: string; buckets: string[]; locked?: boolean; onChange: (text: string) => void }) {
  const [grants, setGrants] = useState(() => grantsOf(text));
  const [raw, setRaw] = useState(!grants);
  const set = (next: Grant[]) => (setGrants(next), onChange(policyOf(next)));
  const toTable = () => { const g = grantsOf(text); if (g) setGrants(g), setRaw(false); };
  const left = buckets.filter((b) => !grants?.some((g) => g.bucket === b));
  return (
    <div className="s3-policy">
      <div className="s3-kinds" role="radiogroup" aria-label="How to edit it">
        <button type="button" role="radio" aria-checked={!raw} disabled={raw && !grantsOf(text)} title={raw && !grantsOf(text) ? "It says more than the easy way can" : undefined} onClick={toTable}>Easy</button>
        <button type="button" role="radio" aria-checked={raw} onClick={() => setRaw(true)}>JSON</button>
      </div>
      {raw || !grants ? <Json text={text} locked={locked} onChange={onChange} /> : (
        <>
          <div className="s3-recipes" role="radiogroup" aria-label="What it allows">
            {recipes.map((it) => { const on = grants.length > 0 && grants.every((g) => recipeOf(g) === it); return (
              <button key={it.id} type="button" role="radio" aria-checked={on} disabled={locked} onClick={() => set((grants.length ? grants : [{ bucket: left[0] ?? "*", folder: "" }]).map((g) => ({ ...g, read: it.read, write: it.write, remove: it.remove })))}><b>{it.name}</b><span className="hint">{it.about}</span></button>
            ); })}
          </div>
          <table className="s3-rights">
            <thead><tr><th>Where</th><th>Only in the folder</th>{WAYS.map(([k, label]) => <th key={k}>{label}</th>)}<th /></tr></thead>
            <tbody>
              {grants.map((g, i) => (
                <tr key={g.bucket}>
                  <td>{g.bucket === "*" ? "All buckets" : g.bucket}</td>
                  <td>{locked ? g.folder || "–" : <Text label={`Folder of ${g.bucket}`} value={g.folder} placeholder="All of it" onDone={(to) => set(grants.map((o, j) => (j === i ? { ...o, folder: to && `${to.replace(/^\/+|\/+$/g, "")}/` } : o)))} />}</td>
                  {WAYS.map(([k, label]) => <td key={k}><input type="checkbox" disabled={locked} aria-label={`${label} ${g.bucket}`} checked={g[k]} onChange={(e) => set(grants.map((o, j) => (j === i ? { ...o, [k]: e.target.checked } : o)))} /></td>)}
                  <td>{!locked && <button type="button" className="s3-x" title="Remove" aria-label={`Remove ${g.bucket}`} onClick={() => set(grants.filter((_, j) => j !== i))}>{icons.close}</button>}</td>
                </tr>
              ))}
              {!locked && <tr><td colSpan={6}><select aria-label="Add a bucket" value="" onChange={(e) => { const like = grants[0] ?? recipes[0]; set([...grants, { bucket: e.target.value, folder: "", read: like.read, write: like.write, remove: like.remove }]); }}><option value="" disabled>{grants.length ? "Add another bucket…" : "Choose a bucket…"}</option>{!grants.some((g) => g.bucket === "*") && <option value="*">All buckets</option>}{left.map((b) => <option key={b}>{b}</option>)}</select></td></tr>}
            </tbody>
          </table>
        </>
      )}
      <p className="s3-words">{describe(text)}</p>
    </div>
  );
}

function Json({ text, locked, onChange }: { text: string; locked?: boolean; onChange: (text: string) => void }) {
  const place = useRef<HTMLDivElement>(null), now = useRef(onChange);
  now.current = onChange;
  useEffect(() => {
    const editor = new EditorView({ parent: place.current!, state: EditorState.create({ doc: text, extensions: [
      baseActions, basicSetup, darcula("policy.json"), json(), EditorState.readOnly.of(!!locked), EditorView.contentAttributes.of({ "aria-label": "Policy" }),
      EditorView.darkTheme.of(setting("appearance.theme") !== "light"), EditorView.updateListener.of((u) => u.docChanged && now.current(u.state.doc.toString())),
    ] }) });
    return () => editor.destroy();
  }, []);
  return <div className="s3-json" ref={place} />;
}

/** What these policies come to, bucket by bucket. */
export function Can({ policies, limits, buckets }: { policies: string[]; limits?: string[]; buckets: string[] }) {
  const some = buckets.flatMap((b) => rightsIn(policies, b, limits));
  if (!some.length) return <p className="hint">Nothing. Give it a permission, or a group that has one.</p>;
  return (
    <table className="s3-rights">
      <thead><tr><th>Bucket</th>{WAYS.map(([k, label]) => <th key={k}>{label}</th>)}</tr></thead>
      <tbody>{some.map((g) => <tr key={`${g.bucket}/${g.folder}`}><td>{g.bucket}{g.folder && <span className="hint">/{g.folder}</span>}</td>{WAYS.map(([k, label]) => <td key={k} aria-label={`${label}: ${g[k] ? "yes" : "no"}`}>{g[k] ? icons.check : <span className="hint">–</span>}</td>)}</tr>)}</tbody>
    </table>
  );
}
