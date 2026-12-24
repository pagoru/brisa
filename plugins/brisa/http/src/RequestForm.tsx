/** The form of one request. Each change is an edit of its lines in the file's text. */
import { basicSetup } from "codemirror";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { Decoration, EditorView, MatchDecorator, ViewPlugin, type DecorationSet } from "@codemirror/view";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { actionKeymap } from "@brisa/parts/editor/actions";
import { baseActions } from "@brisa/parts/editor/keymap";
import { languageFor } from "@brisa/parts/editor/language";
import { darcula } from "@brisa/parts/editor/theme";
import { activeBindings } from "@brisa/parts/keymap";
import { K, MAC } from "@brisa/parts/keys";
import { setting } from "@brisa/parts/settings/store";
import { bodyOf, params, places, setBody, setHeader, setNamedHeader, setTarget, withParams, type Pair } from "./edit";
import { Field, type Value } from "./Field";
import type { Parsed } from "@brisa/parts/http/parse";
import { fill, REFERENCE } from "@brisa/parts/http/variables";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
export type Tab = "params" | "headers" | "auth" | "body";

type FormProps = {
  text: string; request: Parsed; tab: Tab; setTab: (tab: Tab) => void; value: Value; busy: boolean;
  send: () => void; editEnvironments: () => void; write: (text: string) => void; title: ReactNode;
  /** Why an edit was not saved. */
  note: string;
};

export function RequestForm({ text, request, tab, setTab, value, busy, send, editEnvironments, write, title, note }: FormProps) {
  const headers = places(text, request).headers;
  const pairs = params(request.url);
  const body = bodyOf(text, request);
  const auth = headers.find((h) => h.on && h.name.toLowerCase() === "authorization")?.value ?? "";
  const kind = /^bearer(\s|$)/i.test(auth) ? "bearer" : /^basic(\s|$)/i.test(auth) ? "basic" : auth ? "other" : "none";
  const missing = new Set<string>();
  const address = fill(request.url, (n) => {
    const known = value(n);
    if (REFERENCE.test(n) && known) return `<${known}>`;
    return known;
  }, missing);
  const count = (n: number) => (n ? <span className="hint"> {n}</span> : null);
  const setUrl = (url: string) => write(setTarget(text, request, request.method, url));

  return (
    <div className="req-form">
      {title}
      {note && <div className="req-note error">{note}</div>}
      <div className="req-bar">
        <select className={`req-method ${request.method}`} aria-label="Method" value={request.method} onChange={(e) => write(setTarget(text, request, e.target.value, request.url))}>
          {[...new Set([...METHODS, request.method])].map((m) => <option key={m}>{m}</option>)}
        </select>
        <Field label="Address" text={request.url} value={value} onChange={(url) => url.trim() && setUrl(url.trim())} />
        <button className="req-send" disabled={busy} title={K("Send Request (⌘⏎)")} onClick={send}>Send</button>
      </div>
      <div className="http-tabs" role="tablist">
        {([["params", "Params", count(pairs.length)], ["headers", "Headers", count(headers.filter((h) => h.on).length)], ["auth", "Auth", kind === "none" ? null : <span className="req-dot" />], ["body", "Body", body ? <span className="req-dot" /> : null]] as [Tab, string, ReactNode][]).map(([id, label, mark]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}{mark}</button>
        ))}
      </div>
      <div className="req-page">
        {tab === "params" && (
          <>
            <Pairs pairs={pairs} value={value} set={(i, pair) => {
              const next = [...pairs];
              if (pair) next[i] = pair;
              else next.splice(i, 1);
              setUrl(withParams(request.url, next));
            }} />
            <div className="req-sent"><span className="hint">Address as sent</span><code>{address}</code>
              {missing.size > 0 && <span className="error">No value for {[...missing].map((n) => `{{${n}}}`).join(", ")}</span>}
              {missing.size > 0 && <button className="req-set" onClick={editEnvironments}>Edit Environments…</button>}
            </div>
          </>
        )}
        {tab === "headers" && <Pairs pairs={headers} value={value} toggles set={(i, pair) => write(setHeader(text, request, i, pair))} />}
        {tab === "auth" && <Auth kind={kind} auth={auth} value={value} set={(v) => write(setNamedHeader(text, request, "Authorization", v))} />}
        {tab === "body" && <Body text={text} request={request} body={body} headers={headers} value={value} write={write} />}
      </div>
    </div>
  );
}

function Pairs({ pairs, set, value, toggles }: { pairs: Pair[]; set: (index: number, pair?: Pair) => void; value: Value; toggles?: boolean }) {
  // The empty row at the end becomes a real one with its first letter.
  const rows: Pair[] = [...pairs, { name: "", value: "", on: true }];
  return (
    <div className="req-pairs">
      {rows.map((pair, i) => {
        const real = i < pairs.length;
        const { name, value: v, on } = pair;
        return (
          <div key={i} className={on ? "req-pair" : "req-pair off"}>
            {toggles && <input type="checkbox" aria-label="Send this header" title={on ? "Sent. Unchecking comments the line out" : "Commented out in the file"} disabled={!real} checked={real && on} onChange={(e) => set(i, { name, value: v, on: e.target.checked })} />}
            <Field label="Name" hint="Name" text={name} value={value} onChange={(n) => (n.trim() || real) && n.trim() && set(i, { name: toggles ? n.replace(/[^!$%&'*+.^`|~\w-]/g, "") : n, value: v, on })} />
            <Field label="Value" hint="Value" text={v} value={value} disabled={!real} onChange={(next) => set(i, { name, value: next, on })} />
            <button className="req-x" title="Remove" disabled={!real} onClick={() => set(i)}>×</button>
          </div>
        );
      })}
    </div>
  );
}

function Auth({ kind, auth, set, value }: { kind: string; auth: string; set: (value?: string) => void; value: Value }) {
  const rest = auth.replace(/^\S+\s*/, "");
  const [, user = "", password = ""] = /^([^\s:]*)(?:\s*:\s*|\s+)?(.*)$/.exec(rest) ?? [];
  return (
    <div className="req-fields">
      <label><span>Type</span>
        <select value={kind} onChange={(e) => set({ none: undefined, bearer: "Bearer {{token}}", basic: "Basic user password", other: auth || "Token" }[e.target.value])}>
          <option value="none">None</option><option value="bearer">Bearer token</option><option value="basic">Basic</option><option value="other">Other</option>
        </select>
      </label>
      {kind === "bearer" && <label><span>Token</span><Field label="Token" text={rest} value={value} onChange={(t) => set(`Bearer ${t}`)} /></label>}
      {kind === "basic" && <label><span>User</span><Field label="User" text={user} value={value} onChange={(u) => set(`Basic ${u} ${password}`)} /></label>}
      {kind === "basic" && <label><span>Password</span><Field label="Password" text={password} value={value} onChange={(p) => set(`Basic ${user} ${p}`)} /></label>}
      {kind === "other" && <label><span>Value</span><Field label="Value" text={auth} value={value} onChange={(t) => t && set(t)} /></label>}
      <span className="hint">{kind === "none" ? "No Authorization header is sent." : "Written as the Authorization header."}</span>
    </div>
  );
}

const TYPES = { json: "application/json", xml: "application/xml", form: "application/x-www-form-urlencoded", text: "text/plain" } as Record<string, string>;

function Body({ text, request, body, headers, value, write }: { text: string; request: Parsed; body: string; headers: Pair[]; value: Value; write: (text: string) => void }) {
  const type = headers.find((h) => h.on && h.name.toLowerCase() === "content-type")?.value.toLowerCase() ?? "";
  const [asked, setAsked] = useState("");
  const kind = /^<@?\s/.test(body) ? "file" : type.includes("json") ? "json" : type.includes("xml") ? "xml" : type.includes("urlencoded") ? "form" : body || type || asked ? "text" : "none";
  const file = /^<(@?)\s+(.*)$/.exec(body);
  const choose = (next: string) => {
    setAsked(next === "text" ? "text" : "");
    if (next === "none") return write(setNamedHeader(setBody(text, request, ""), request, "Content-Type"));
    if (next === "file") return write(setBody(text, request, "< ./file"));
    const kept = kind === "file" || kind === "form" || next === "form" ? "" : body;
    // The body is below the headers, so it is changed first: the lines above it stay where they are.
    write(setNamedHeader(setBody(text, request, kept || (next === "json" ? "{\n  \n}" : "")), request, "Content-Type", TYPES[next]));
  };
  const pairs = kind === "form" ? params(`?${body.split("\n").map((l) => l.trim()).join("")}`) : [];
  return (
    <div className="req-body">
      <div className="req-kind">
        <select aria-label="Body type" value={kind} onChange={(e) => choose(e.target.value)}>
          <option value="none">No body</option><option value="json">JSON</option><option value="form">Form</option><option value="xml">XML</option><option value="text">Text</option><option value="file">File</option>
        </select>
        <span className="hint">{kind === "file" ? type || "Sent as it is" : type}</span>
      </div>
      {kind === "form"
        ? <Pairs pairs={pairs} value={value} set={(i, pair) => {
          const next = [...pairs];
          if (pair) next[i] = pair;
          else next.splice(i, 1);
          write(setBody(text, request, withParams("", next).slice(1).split("&").join(body.includes("\n") || !body ? "\n&" : "&")));
        }} />
        : kind === "file"
        ? (
          <div className="req-fields">
            <label><span>File</span><Field label="File" text={file![2]} value={value} onChange={(f) => write(setBody(text, request, `<${file![1]} ${f || "./"}`))} /></label>
            <label><span /><span className="req-check"><input type="checkbox" checked={!!file![1]} onChange={(e) => write(setBody(text, request, `<${e.target.checked ? "@" : ""} ${file![2]}`))} /> Fill its variables</span></label>
          </div>
        )
        : kind === "none"
        ? <div className="center">This request has no body</div>
        : <Code key={kind} name={`body.${kind === "text" ? "txt" : kind}`} text={body} onChange={(next) => write(setBody(text, request, next.replace(/\n+$/, "")))} />}
    </div>
  );
}

const variable = new MatchDecorator({ regexp: /\{\{.+?\}\}/g, decoration: Decoration.mark({ class: "req-var" }) });
const variables = ViewPlugin.define((view) => ({
  marks: variable.createDeco(view) as DecorationSet,
  update(u) { this.marks = variable.updateDeco(u, this.marks); },
}), { decorations: (plugin) => plugin.marks });

function Code({ name, text, onChange }: { name: string; text: string; onChange: (text: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const change = useRef(onChange);
  change.current = onChange;
  const own = useRef(text);
  useEffect(() => {
    const language = new Compartment();
    const editor = view.current = new EditorView({ parent: host.current!, state: EditorState.create({ doc: text, extensions: [
      baseActions, actionKeymap(activeBindings(), MAC), basicSetup, darcula(name), language.of([]), Prec.highest(variables), EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged || u.transactions.some((t) => t.isUserEvent("sync"))) return;
        own.current = u.state.doc.toString().replace(/\n+$/, "");
        change.current(u.state.doc.toString());
      }),
    ] }) });
    void languageFor(name)?.then((support) => editor.dispatch({ effects: language.reconfigure(support) }));
    return () => editor.destroy();
  }, []);
  useEffect(() => {
    const editor = view.current!;
    if (text === own.current || text === editor.state.doc.toString()) return;
    own.current = text;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, userEvent: "sync" });
  }, [text]);
  return <div ref={host} className="req-code" />;
}
