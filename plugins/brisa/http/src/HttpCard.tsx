/** The response of the last request run, and the project's history of them. */
import { save } from "@tauri-apps/plugin-dialog";
import { ask } from "@brisa/parts/dialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { createViewer } from "@brisa/parts/editor/viewer";
import { baseName, useProject } from "@brisa/parts/project";
import { httpSaveBody, type Entry, type Result } from "@brisa/parts/http/api";
import { decode, duration, header, kindOf, prettyJson, SHOWN_TEXT, size } from "@brisa/parts/http/body";
import { cancel, clearHistory, open, refresh, send, update, useHttp, type Tab } from "@brisa/parts/http/store";
import { curl } from "@brisa/parts/http/variables";
import "@brisa/parts/http/http.css";

const TABS: [Tab, string][] = [
  ["body", "Body"],
  ["headers", "Headers"],
  ["raw", "Raw"],
  ["request", "Request"],
  ["history", "History"],
];

const tone = (entry: Entry) => {
  const status = entry.response?.status ?? 0;
  if (status >= 200 && status < 300) return "ok";
  if (status >= 300 && status < 400) return "moved";
  return status >= 400 && status < 500 ? "refused" : "failed";
};

/** `empty` is what it says before there is a response. */
export function HttpCard({ empty = "Run a request from a .http file" }: { empty?: string }) {
  const { root, openFile } = useProject();
  const { shown, pending, error, history, tab } = useHttp(root);

  useEffect(() => void refresh(root), [root]);

  const entry = shown?.entry;
  return (
    <div className="fill http">
      {pending
        ? (
          <div className="http-status">
            <span className="spinner" />
            <span className="url" title={pending.label}>{pending.label}</span>
            <button onClick={() => cancel(root)}>Cancel</button>
          </div>
        )
        : entry && (
          <div className="http-status">
            <span className={`code ${tone(entry)}`}>
              {entry.response ? `${entry.response.status} ${entry.response.reason}` : "Failed"}
            </span>
            <span className="fact">{duration(entry.took)}</span>
            {entry.response && <span className="fact">{size(entry.response.size)}</span>}
            <span className="url" title={entry.request.url}>
              {entry.request.method} {entry.response?.url ?? entry.request.url}
            </span>
            <button
              title="Send this same request again"
              onClick={() => send(root, entry.file, entry.name, !!entry.id, entry.request)}
            >
              Run Again
            </button>
          </div>
        )}
      <div className="http-tabs" role="tablist">
        {TABS.map(([value, label]) => (
          <button key={value} role="tab" aria-selected={tab === value} onClick={() => update(root, { tab: value })}>
            {label}
          </button>
        ))}
      </div>
      <div className="http-content">
        {tab === "history"
          ? <History history={history} shown={entry?.id} />
          : pending
          ? <div className="center">Waiting for the response…</div>
          : error
          ? <div className="center error">{error}</div>
          : !shown
          ? <div className="center">{empty}</div>
          : tab === "headers"
          ? <Headers headers={shown.entry.response?.headers ?? []} />
          : tab === "raw"
          ? <Raw result={shown} />
          : tab === "request"
          ? (
            <div className="http-request">
              <div className="http-origin">
                <button onClick={() => openFile(shown.entry.file)}>Open {baseName(shown.entry.file)}</button>
                <button onClick={() => navigator.clipboard.writeText(curl(shown.entry.request))}>Copy as cURL</button>
              </div>
              <Text name="request.http" text={asText(shown.entry)} />
            </div>
          )
          : <Body key={`${shown.entry.at} ${shown.entry.id}`} result={shown} />}
      </div>
    </div>
  );
}

const asText = ({ request }: Entry) =>
  [
    `${request.method} ${request.url}`,
    ...request.headers.map(([name, value]) => `${name}: ${value}`),
    "",
    ...request.body.map((part) => ("text" in part ? part.text.replace(/\r\n/g, "\n") : `< ${part.file}\n`)),
  ].join("\n");

function History({ history, shown }: { history: Entry[]; shown?: string }) {
  const { root } = useProject();
  if (!history.length) return <div className="center">No responses yet</div>;
  const today = new Date().toDateString();
  const when = (at: number) => {
    const date = new Date(at);
    return date.toDateString() === today ? date.toLocaleTimeString() : date.toLocaleString();
  };
  return (
    <div className="http-history">
      <div className="http-origin">
        <span className="hint">Kept on this computer, in .brisa/http</span>
        <button
          onClick={async () => {
            if (await ask("Delete every kept response of this project?", { kind: "warning" })) await clearHistory(root);
          }}
        >
          Clear
        </button>
      </div>
      {history.map((entry) => (
        <button key={entry.id} className={entry.id === shown ? "row selected" : "row"} onClick={() => open(root, entry.id)}>
          <span className={`code ${tone(entry)}`}>{entry.response?.status ?? "ERR"}</span>
          <span className="method">{entry.request.method}</span>
          <span className="url" title={entry.request.url}>{entry.name || entry.request.url}</span>
          <span className="fact">{duration(entry.took)}</span>
          <span className="fact">{when(entry.at)}</span>
        </button>
      ))}
    </div>
  );
}

function Headers({ headers }: { headers: [string, string][] }) {
  if (!headers.length) return <div className="center">No headers</div>;
  return (
    <div className="http-headers">
      <table>
        <tbody>
          {headers.map(([name, value], i) => (
            <tr key={i}>
              <th>{name}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Text({ name, text }: { name: string; text: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => createViewer(host.current!, name, text), [name, text]);
  return <div ref={host} className="http-text" />;
}

/** For what is not on screen: binary bodies and the rest of a long one. */
function Save({ result }: { result: Result }) {
  const { root } = useProject();
  const [note, setNote] = useState("");
  if (!result.entry.id) return null;
  const store = async () => {
    const destination = await save({ title: "Save response body" });
    if (!destination) return;
    await httpSaveBody(root, result.entry.id, destination).then(
      () => setNote("Saved"),
      (e) => setNote(String(e)),
    );
  };
  return (
    <>
      <button onClick={store}>Save to File…</button>
      {note && <span className="hint">{note}</span>}
    </>
  );
}

const typeOf = ({ entry }: Result) => header(entry.response?.headers ?? [], "content-type");

function Body({ result }: { result: Result }) {
  const { entry, body } = result;
  const type = typeOf(result);
  const kind = useMemo(() => kindOf(type, body), [result]);
  const [url, setUrl] = useState("");
  const text = useMemo(() => {
    if (kind.type !== "json" && kind.type !== "text") return "";
    const decoded = decode(body.subarray(0, SHOWN_TEXT), type);
    return kind.type === "json" ? prettyJson(decoded) : decoded;
  }, [result]);

  useEffect(() => {
    if (kind.type !== "image") return;
    const created = URL.createObjectURL(new Blob([body], { type: kind.mime }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [result]);

  if (!entry.response) return <div className="center error">{entry.error}</div>;
  const cut = entry.response.cut ?? (text && body.length > SHOWN_TEXT ? `Showing the first ${size(SHOWN_TEXT)}` : null);
  if (!body.length) return <div className="center">The response has no body</div>;
  if (kind.type === "binary") {
    return (
      <div className="center">
        {type || "Binary data"}, {size(body.length)}
        <Save result={result} />
      </div>
    );
  }
  return (
    <div className="http-body">
      {cut && (
        <div className="http-origin">
          <span className="hint">{cut}</span>
          <Save result={result} />
        </div>
      )}
      {kind.type === "image"
        ? <div className="image">{url && <img src={url} alt="Response" />}</div>
        : <Text name={kind.name} text={text} />}
    </div>
  );
}

function Raw({ result }: { result: Result }) {
  const { response, error } = result.entry;
  const text = useMemo(() => {
    if (!response) return error ?? "";
    const head = [`${response.version} ${response.status} ${response.reason}`, ...response.headers.map(([k, v]) => `${k}: ${v}`)];
    return `${head.join("\n")}\n\n${decode(result.body.subarray(0, SHOWN_TEXT), typeOf(result))}`;
  }, [result]);
  return (
    <div className="http-body">
      <Text name="response.txt" text={text} />
    </div>
  );
}
