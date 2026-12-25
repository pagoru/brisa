/** The issues of the project's GitHub repository: a list, one with its comments, and a form for a new one. */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { message } from "@brisa/parts/dialog";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { useSplit } from "@brisa/parts/git/Splitter";
import { GithubAccount } from "@brisa/parts/GithubAccount";
import { chevron, icons } from "@brisa/parts/icons";
import { invoke } from "@brisa/parts/invoke";
import { isMod, K } from "@brisa/parts/keys";
import { comment, comments, createIssue, editIssue, matchesGithub, useGithubIssues, type Comment, type Edit, type GithubIssue, type Label } from "./github";
import { MarkdownPreview } from "@brisa/parts/markdown/MarkdownPreview";
import { useProject } from "@brisa/parts/project";
import { BranchButton } from "./BranchButton";
import { branchName } from "./branchName";
import { useKept } from "./kept";
import { statusMark } from "./marks";

const PAGE = 100;
const markOf = (issue: GithubIssue) => statusMark(issue.state === "open" ? "open" : issue.reason === "not_planned" ? "wontfix" : "done");
const day = (time: string) => new Date(time).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const tint = (label: Label) => ({ "--label": `#${label.color}` }) as CSSProperties;

export function GithubIssues({ repo, visible }: { repo: string; visible: boolean }) {
  const [limit, setLimit] = useState(PAGE);
  const { data, error, load } = useGithubIssues(repo, visible, limit);
  const [shown, setShown] = useState<number | "new">();
  const [draft, setDraft] = useState<Draft>();
  const [filter, setFilter] = useState("");
  const query = useDeferredValue(filter.trim());
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set(["closed"]));
  const [menu, setMenu] = useState<MenuAt>();
  const [busy, setBusy] = useState(false);
  const { width, splitter } = useSplit("issues.list", 420, 240, 900);
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const found = (data?.issues ?? []).filter((i) => matchesGithub(i, query));
    return [
      { id: "open", name: "Open", issues: found.filter((i) => i.state === "open") },
      { id: "closed", name: "Closed", issues: found.filter((i) => i.state === "closed") },
    ].filter((g) => g.issues.length);
  }, [data, query]);
  useEffect(() => void list.current?.querySelector(".row.selected")?.scrollIntoView({ block: "nearest" }), [shown]);

  if (!data) return <div className={error ? "center error" : "center"}>{error || "Asking GitHub…"}</div>;
  if (data.state === "off") {
    return (
      <div className="center issues-none">
        <b>{repo} has its GitHub issues turned off</b>
        <span className="hint">You can turn them on in the repository's settings on GitHub. The Brisa tab works without them.</span>
        <button className="primary" onClick={() => void invoke("open_url", { url: `https://github.com/${repo}/settings` })}>Open Repository Settings</button>
      </div>
    );
  }
  if (data.state === "signin") {
    return (
      <div className="issues-signin">
        <span className="hint">Sign in to GitHub to see the issues of {repo}.</span>
        <GithubAccount compact onChange={(login) => login && void load()} />
      </div>
    );
  }

  const attempt = async (title: string, run: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run();
      await load();
      return true;
    } catch (e) {
      await message(String(e), { title, kind: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const edit = (issue: GithubIssue, change: Edit) => attempt("Could not change the issue", () => editIssue(repo, issue.number, change));
  const create = ({ title, body, labels }: Draft) =>
    attempt("Could not create the issue", async () => {
      const number = await createIssue(repo, title.trim(), body, labels);
      setDraft(undefined);
      setFilter("");
      setShown(number);
    });
  const current = typeof shown === "number" ? data.issues.find((i) => i.number === shown) : undefined;
  const adding = shown === "new";
  const isOpen = (id: string) => !!query || !folded.has(id);
  const rows = groups.flatMap((g) => (isOpen(g.id) ? g.issues : []));
  const open = (issue: GithubIssue) => void invoke("open_url", { url: issue.url });
  const states = (issue: GithubIssue) =>
    issue.state === "open"
      ? [
        { label: "Close as Completed", run: () => void edit(issue, { state: "closed", reason: "completed" }) },
        { label: "Close as Not Planned", run: () => void edit(issue, { state: "closed", reason: "not_planned" }) },
      ]
      : [{ label: "Reopen", run: () => void edit(issue, { state: "open" }) }];
  const openMenu = (e: MouseEvent, issue: GithubIssue) => {
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...states(issue),
        "separator",
        { label: "Open on GitHub", run: () => open(issue) },
        { label: "Copy Link", run: () => void navigator.clipboard.writeText(issue.url) },
      ],
    });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !rows.length) return;
    e.preventDefault();
    const at = rows.findIndex((i) => i.number === shown);
    setShown(rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + step))].number);
  };

  return (
    <div className={current || adding ? "issues-page has-one" : "issues-page"}>
      <div className="git-bar issues-top">
        <button className="primary" onClick={() => setShown("new")}>{draft && !adding ? "Continue New Issue" : "New Issue"}</button>
        <input value={filter} placeholder="Filter issues…" title="By text, #number, label or person" aria-label="Filter issues" spellCheck={false} onChange={(e) => setFilter(e.target.value)} />
        <span className="git-gap" />
        {error && <span className="git-head issues-offline" title={error}>{icons.warning}Could not reach GitHub</span>}
        <button className="card-action" title="Read Again" aria-label="Read again" onClick={() => void load()}>{icons.reload}</button>
      </div>
      <div className="issues-body">
        <div ref={list} className="tree issues-list" style={{ "--list-w": `${width}px` } as CSSProperties} tabIndex={0} onKeyDown={onKeyDown}>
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
                <b>{group.name}</b>
                <span className="hint">{group.issues.length}</span>
              </div>
              {isOpen(group.id) && group.issues.map((issue) => (
                <div
                  key={issue.number}
                  className={issue.number === shown ? "row issue selected" : "row issue"}
                  title={issue.title}
                  onClick={() => setShown(issue.number)}
                  onContextMenu={(e) => openMenu(e, issue)}
                >
                  {markOf(issue)}
                  <span className="hint issue-id">#{issue.number}</span>
                  <span className="issue-summary">{issue.title}</span>
                  {issue.labels.map((l) => <span key={l.name} className="issue-label" style={tint(l)}>{l.name}</span>)}
                  <span className="hint issue-extra">{[issue.assignees.join(", "), issue.comments > 0 && `${issue.comments} ${issue.comments === 1 ? "comment" : "comments"}`].filter(Boolean).join(" · ")}</span>
                </div>
              ))}
            </section>
          ))}
          {!groups.length && <div className="git-note">{query ? "No issue matches." : "No issues yet."}</div>}
          {data.more && <button onClick={() => setLimit(limit + PAGE)}>Load Older Issues</button>}
        </div>
        {(current || adding) && splitter}
        {adding && (
          <NewIssue
            draft={draft ?? { title: "", body: "", labels: [] }}
            labels={data.labels}
            busy={busy}
            onDraft={setDraft}
            onCancel={() => (setDraft(undefined), setShown(undefined))}
            onCreate={(d) => void create(d)}
          />
        )}
        {current && (
          <View
            key={current.number}
            visible={visible}
            repo={repo}
            main={data.main}
            issue={current}
            labels={data.labels}
            busy={busy}
            onBack={() => setShown(undefined)}
            onEdit={(change) => edit(current, change)}
            onMenu={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              setMenu({ x: box.left, y: box.bottom + 4, items: states(current) });
            }}
            onComment={(body) => attempt("Could not send the comment", () => comment(repo, current.number, body))}
            onOpen={() => open(current)}
          />
        )}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

type PickProps = { labels: Label[]; picked: string[]; disabled?: boolean; onToggle: (name: string, on: boolean) => void };

function LabelPicker({ labels, picked, disabled, onToggle }: PickProps) {
  return labels.map((l) => {
    const on = picked.includes(l.name);
    return (
      <button key={l.name} type="button" className="issue-label" style={tint(l)} disabled={disabled} aria-pressed={on} onClick={() => onToggle(l.name, !on)}>
        {l.name}
      </button>
    );
  });
}

type Draft = { title: string; body: string; labels: string[] };
type NewProps = { draft: Draft; labels: Label[]; busy: boolean; onDraft: (draft: Draft) => void; onCancel: () => void; onCreate: (draft: Draft) => void };

function NewIssue({ draft, labels, busy, onDraft, onCancel, onCreate }: NewProps) {
  const ready = !!draft.title.trim() && !busy;
  return (
    <form
      className="issue-side"
      onSubmit={(e) => (e.preventDefault(), ready && onCreate(draft))}
      onKeyDown={(e) => {
        if (e.key === "Enter" && isMod(e.nativeEvent) && ready) e.preventDefault(), onCreate(draft);
      }}
    >
      <div className="issue-form">
        <label>
          Title
          <input autoFocus value={draft.title} onChange={(e) => onDraft({ ...draft, title: e.target.value })} />
        </label>
        <label>
          Description
          <textarea rows={12} value={draft.body} onChange={(e) => onDraft({ ...draft, body: e.target.value })} />
        </label>
        {labels.length > 0 && <div className="issue-labels"><span>Labels</span><LabelPicker labels={labels} picked={draft.labels} onToggle={(name, on) => onDraft({ ...draft, labels: on ? [...draft.labels, name] : draft.labels.filter((n) => n !== name) })} /></div>}
      </div>
      <div className="git-bar issue-foot">
        <span className="hint">Markdown. It is created on GitHub.</span>
        <span className="git-gap" />
        <button type="button" onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={!ready} title={K("⌘↩")}>{busy ? "Creating…" : "Create Issue"}</button>
      </div>
    </form>
  );
}

type ViewProps = {
  visible: boolean;
  repo: string;
  /** The repository's default branch. */
  main: string;
  issue: GithubIssue;
  labels: Label[];
  busy: boolean;
  onBack: () => void;
  onEdit: (change: Edit) => Promise<boolean>;
  onMenu: (e: MouseEvent<HTMLButtonElement>) => void;
  onComment: (body: string) => Promise<boolean>;
  onOpen: () => void;
};

function View({ visible, repo, main, issue, labels, busy, onBack, onEdit, onMenu, onComment, onOpen }: ViewProps) {
  const { root } = useProject();
  const [edit, setEdit] = useKept<{ title: string; body: string; before: Pick<GithubIssue, "title" | "body"> }>(`${repo}#${issue.number}`);
  const [thread, setThread] = useState<Comment[]>();
  const [trouble, setTrouble] = useState("");
  const [reply = "", setReply] = useKept<string>(`${repo}#${issue.number} comment`);
  useEffect(() => {
    let gone = false;
    comments(repo, issue.number).then((found) => !gone && (setThread(found), setTrouble("")), (e) => !gone && setTrouble(String(e)));
    return () => void (gone = true);
  }, [issue.number, issue.comments]);
  const path = `${root}/README.md`;

  return (
    <div className="issue-side">
      <div className="issue-head">
        <button className="card-action issue-back" title="Back to the list" aria-label="Back to the list" onClick={onBack}>{icons.log}</button>
        {markOf(issue)}
        <span className="hint">#{issue.number}</span>
        {edit ? <input autoFocus value={edit.title} aria-label="Title" onChange={(e) => setEdit({ ...edit, title: e.target.value })} /> : <b>{issue.title}</b>}
        {!edit && <button className="card-action" title="Open on GitHub" aria-label="Open on GitHub" onClick={onOpen}>{icons.newWindow}</button>}
        {edit
          ? (
            <>
              <button onClick={() => setEdit(undefined)}>Cancel</button>
              <button className="primary" disabled={busy || !edit.title.trim()} onClick={() => void onEdit({ text: { title: edit.title.trim(), body: edit.body }, before: edit.before }).then((ok) => ok && setEdit(undefined))}>Save</button>
            </>
          )
          : (
            <>
              <BranchButton key={issue.number} id={issue.number} name={branchName(issue.number, issue.title)} repo={repo} main={main} active={visible} />
              <button onClick={() => setEdit({ title: issue.title, body: issue.body, before: { title: issue.title, body: issue.body } })}>Edit</button>
              {issue.state === "open" ? <button disabled={busy} onClick={onMenu}>Close…</button> : <button disabled={busy} onClick={() => void onEdit({ state: "open" })}>Reopen</button>}
            </>
          )}
      </div>
      <div className="git-bar issue-fields">
        <span className="hint">{[`${issue.author} on ${day(issue.created)}`, issue.assignees.length && `assigned to ${issue.assignees.join(", ")}`, issue.reason === "not_planned" && "not planned"].filter(Boolean).join(" · ")}</span>
        <span className="issue-labels"><LabelPicker labels={labels} picked={issue.labels.map((l) => l.name)} disabled={busy} onToggle={(name, on) => void onEdit(on ? { addLabel: name } : { removeLabel: name })} /></span>
      </div>
      {edit
        ? <textarea className="issue-source" value={edit.body} aria-label="Description" spellCheck={false} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
        : (
          <div className="issue-thread">
            {issue.body.trim() ? <MarkdownPreview path={path} source={issue.body} /> : <div className="git-note">No description.</div>}
            {trouble && <div className="git-note">The comments could not be read. {trouble}</div>}
            {!thread && !trouble && issue.comments > 0 && <div className="git-note">Reading comments…</div>}
            {thread?.map((c, i) => (
              <article key={i} className="issue-comment">
                <header><b>{c.author}</b><span className="hint">{day(c.created)}</span></header>
                <MarkdownPreview path={path} source={c.body} />
              </article>
            ))}
            <div className="issue-reply">
              <textarea rows={3} value={reply} placeholder="Write a comment" aria-label="Write a comment" onChange={(e) => setReply(e.target.value || undefined)} />
              <div><button disabled={busy || !reply.trim()} onClick={() => void onComment(reply.trim()).then((ok) => ok && setReply(undefined))}>Comment</button></div>
            </div>
          </div>
        )}
    </div>
  );
}
