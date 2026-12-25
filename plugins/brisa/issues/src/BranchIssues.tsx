/** The Markdown issues of the project's `issues` branch: by status, one at a time, and a form for a new one. */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { attempt, changed, useGitData } from "@brisa/parts/git/repo";
import { whenQuiet } from "@brisa/parts/typing";
import { useSplit } from "@brisa/parts/git/Splitter";
import { chevron, icons } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { issuesCreate, issuesDiscard, issuesInit, issuesRead, issuesSend, issuesUpdate } from "./api";
import { IssueForm, type Draft } from "./IssueForm";
import { IssueView } from "./IssueView";
import { statusMark, typeMark } from "./marks";
import { CLOSED, GROUPS, matches, parseIssue, parseTemplate, setField, sorted, statusName, type Issue } from "./parse";
import { ResolveDialog } from "./ResolveDialog";

const NEW = "new";

const EVERY_MS = 5 * 60_000;
/** Coming back to the window asks again, but not each time. */
const RECENT_MS = 60_000;
const asked = new Map<string, number>();

/** Asks the remote. How it went is in what is read next. */
async function refresh(root: string) {
  asked.set(root, Date.now());
  await issuesRead(root, true).catch(() => {});
  changed(root, true);
}

/** Keeps the branch fresh while the card shows. */
function useRemote(root: string, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const quiet = () => whenQuiet(`issues:${root}`, () => void refresh(root));
    const back = () => Date.now() - (asked.get(root) ?? 0) > RECENT_MS && quiet();
    back();
    const timer = setInterval(quiet, EVERY_MS);
    window.addEventListener("focus", back);
    window.addEventListener("online", quiet);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", back);
      window.removeEventListener("online", quiet);
    };
  }, [root, active]);
}

export function BranchIssues({ visible }: { visible: boolean }) {
  const { root } = useProject();
  const { data, error } = useGitData(root, visible, () => issuesRead(root));
  useRemote(root, visible);
  /** A path, the key of one that waits, `new`, or nothing. */
  const [shown, setShown] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set(CLOSED));
  const [filter, setFilter] = useState("");
  const query = useDeferredValue(filter.trim());
  const [menu, setMenu] = useState<MenuAt>();
  const [closing, setClosing] = useState<{ issue: Issue; status: string }>();
  const [busy, setBusy] = useState(false);
  const { width, splitter } = useSplit("issues.list", 420, 240, 900);
  const list = useRef<HTMLDivElement>(null);

  const issues = useMemo(() => (data?.files ?? []).map(parseIssue), [data?.files]);
  const waiting = useMemo(() => (data?.waiting ?? []).map((w) => ({ ...parseIssue({ path: w.key, text: w.text }), id: "" })), [data?.waiting]);
  const template = useMemo(() => parseTemplate(data?.template ?? ""), [data?.template]);
  const twice = useMemo(() => {
    const seen = new Set<string>();
    return new Set(issues.map((i) => i.id).filter((id) => seen.has(id) || !seen.add(id)));
  }, [issues]);
  const groups = useMemo(() => {
    const found = issues.filter((i) => matches(i, query));
    const known = GROUPS.map(([id]) => id as string);
    return [
      { id: "waiting", name: "Waiting to Be Sent", issues: waiting.filter((i) => matches(i, query)) },
      ...GROUPS.map(([id, name]) => ({
        id: id as string,
        name: name as string,
        issues: sorted(found.filter((i) => i.fields.status === id || (id === "open" && !known.includes(i.fields.status))), id),
      })),
    ].filter((g) => g.issues.length);
  }, [issues, waiting, query]);

  useEffect(() => void list.current?.querySelector(".row.selected")?.scrollIntoView({ block: "nearest" }), [shown]);

  if (error && !data) return <div className="center error">{error}</div>;
  if (!data) return null;
  if (data.state === "norepo") return <div className="center">This project is not a git repository</div>;
  // Without an answer from the remote nobody knows whether the branch is there.
  if (data.state === "none" && data.remote && !data.read) {
    if (!data.offline) return <div className="center">Reading the issues branch…</div>;
    return (
      <div className="center issues-none">
        <b>The issues branch could not be read</b>
        <span className="hint">Git could not fetch it from {data.remote}:</span>
        <pre className="hint">{data.offline}</pre>
        <button className="primary" onClick={() => void refresh(root)}>Try Again</button>
      </div>
    );
  }
  if (data.state === "none") {
    return (
      <div className="center issues-none">
        <b>This project has no issues branch</b>
        <span className="hint">
          Issues are Markdown files on a branch of their own, named issues, so they stay out of your code and its history.
          Brisa creates it with a template, an index and a README{data.remote ? `, and pushes it to ${data.remote}` : ""}. Your files and your current branch are not touched.
        </span>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => (setBusy(true), await attempt(root, "Could not create the branch", () => issuesInit(root)), setBusy(false))}
        >
          Create Issues Branch
        </button>
      </div>
    );
  }

  // One that waited stays in view when it is sent.
  const place = data.sent[shown] ?? shown;
  const current = [...waiting, ...issues].find((i) => i.path === place);
  const at = data.read ? new Date(data.read).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  const adding = shown === NEW;
  const show = (path: string) => (setShown(path), setNote(""));
  // A filter that finds something closed shows it.
  const isOpen = (id: string) => !!query || !folded.has(id);
  const rows = groups.flatMap((g) => (isOpen(g.id) ? g.issues : []));

  const save = (issue: Issue, text: string, before = issue.text) =>
    attempt(root, "Could not save the issue", async () => {
      const path = await issuesUpdate(root, issue.path, before, text);
      // Not when another one was picked meanwhile.
      setShown((now) => (now === issue.path ? path : now));
    });
  const setStatus = (issue: Issue, status: string) => {
    if (CLOSED.includes(status)) return setClosing({ issue, status });
    void save(issue, setField(setField(issue.text, "status", status), "resolution", ""));
  };
  const create = async (text: string) => {
    setBusy(true);
    await attempt(root, "Could not file the issue", async () => {
      const { path, key, taken } = await issuesCreate(root, text);
      setDraft(undefined);
      setFilter("");
      setShown(path ?? key);
      setNote(path && taken ? `${taken} was taken while you were writing, so this one is ${path.replace(/^.*\/(\d+).*$/, "$1")}.` : "");
    });
    setBusy(false);
  };
  const openMenu = (e: MouseEvent, issue: Issue) => {
    e.preventDefault();
    const status = issue.fields.status;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: issue.id
        ? [
          ...GROUPS.map(([id, name]) => ({ label: CLOSED.includes(id) ? `Mark as ${name}…` : `Mark as ${name}`, disabled: id === status, run: () => setStatus(issue, id) })),
          "separator" as const,
          { label: "Copy Number", run: () => void navigator.clipboard.writeText(issue.id) },
          { label: "Copy Path", run: () => void navigator.clipboard.writeText(issue.path) },
        ]
        : [{ label: "Send Now", run: () => void attempt(root, "Could not send", () => issuesSend(root)) }, { label: "Delete", run: () => void attempt(root, "Could not delete", () => issuesDiscard(root, issue.path)) }],
    });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !rows.length) return;
    e.preventDefault();
    const at = rows.findIndex((i) => i.path === place);
    show(rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + step))].path);
  };

  return (
    <div className={current || adding ? "issues-page has-one" : "issues-page"}>
      <div className="git-bar issues-top">
        <button className="primary" onClick={() => show(NEW)}>{draft && !adding ? "Continue New Issue" : "New Issue"}</button>
        <input value={filter} placeholder="Filter issues…" title="By text, number, priority such as p1, kind such as bug, or area such as editor" aria-label="Filter issues" spellCheck={false} onChange={(e) => setFilter(e.target.value)} />
        <span className="git-gap" />
        <span className={data.offline ? "git-head issues-offline" : "git-head"} title={`${data.remote ? `The issues branch of ${data.remote}` : "The issues branch"}${at && `, read at ${at}`}${data.offline && `\n${data.offline}`}`}>
          {data.offline ? icons.warning : icons.branch}
          {data.offline ? at ? `Offline, as of ${at}` : "Offline" : "issues"}
        </span>
        <button className="card-action" title="Read Again" aria-label="Read again" onClick={() => void refresh(root)}>{icons.reload}</button>
      </div>
      <div className="issues-body">
        <div ref={list} className="tree issues-list" style={{ "--list-w": `${width}px` } as React.CSSProperties} tabIndex={0} onKeyDown={onKeyDown}>
          {groups.map((group) => (
            <section key={group.id}>
              <div
                className="row issues-group"
                onClick={() =>
                  setFolded((now) => {
                    const next = new Set(now);
                    if (!next.delete(group.id)) next.add(group.id);
                    return next;
                  })}
              >
                <span className="chevron">{chevron(isOpen(group.id))}</span>
                {statusMark(group.id)}
                <b>{group.name}</b>
                <span className="hint">{group.issues.length}</span>
              </div>
              {isOpen(group.id) && group.issues.map((issue) => (
                <div
                  key={issue.path}
                  className={issue.path === place ? "row issue selected" : "row issue"}
                  title={issue.fields.summary}
                  onClick={() => show(issue.path)}
                  onContextMenu={(e) => openMenu(e, issue)}
                >
                  {typeMark(issue.fields.type)}
                  <span className="hint issue-id">{issue.id || "new"}</span>
                  <span className="issue-summary">{issue.fields.summary}</span>
                  {twice.has(issue.id) && <span className="issue-twice" title={`Another issue is also number ${issue.id}`}>{icons.warning}</span>}
                  <span className="hint issue-area">{issue.fields.area}</span>
                  <span className={`issue-priority ${issue.fields.priority}`}>{issue.fields.priority}</span>
                </div>
              ))}
            </section>
          ))}
          {!groups.length && <div className="git-note">{query ? "No issue matches." : "No issues yet."}</div>}
        </div>
        {(current || adding) && splitter}
        {adding && (
          <IssueForm
            template={template}
            draft={draft}
            onDraft={setDraft}
            busy={busy}
            offline={!!data.offline}
            onCancel={() => (setDraft(undefined), show(""))}
            onCreate={(text) => void create(text)}
          />
        )}
        {current && (
          <IssueView
            key={current.path.replace(/^\w+\//, "")}
            issue={current}
            template={template}
            note={note}
            twice={twice.has(current.id)}
            onBack={() => show("")}
            onStatus={(status) => setStatus(current, status)}
            onSave={(text, before) => save(current, text, before)}
            onSend={() => void attempt(root, "Could not send", () => issuesSend(root))}
            onDiscard={() => void attempt(root, "Could not delete", () => issuesDiscard(root, current.path))}
          />
        )}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {closing && (
        <ResolveDialog
          title={`Mark ${closing.issue.id} as ${statusName(closing.status)}`}
          status={closing.status}
          initial={closing.issue.fields.resolution}
          onClose={() => setClosing(undefined)}
          onDone={(resolution) => void save(closing.issue, setField(setField(closing.issue.text, "status", closing.status), "resolution", resolution))}
        />
      )}
    </div>
  );
}
