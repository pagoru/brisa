/** One issue: its fields as menus and its text as Markdown, or as source while it is edited. */
import { MarkdownPreview } from "@brisa/parts/markdown/MarkdownPreview";
import { icons } from "@brisa/parts/icons";
import { K } from "@brisa/parts/keys";
import { useProject } from "@brisa/parts/project";
import { useKept } from "./kept";
import { typeMark } from "./marks";
import { Box, imageName, join, pasteImages, split } from "./images";
import { issuesImage } from "./api";
import { fromParts, parts, setField, statusName, withBody, type Issue, type Part, type Template } from "./parse";

type Props = {
  issue: Issue;
  template: Template;
  note: string;
  twice: boolean;
  onBack: () => void;
  onStatus: (status: string) => void;
  /** `before` is the text the change was made on. */
  onSave: (text: string, before: string) => Promise<boolean>;
  onSend: () => void;
  onDiscard: () => void;
};

export function IssueView({ issue, template, note, twice, onBack, onStatus, onSave, onSend, onDiscard }: Props) {
  const { root } = useProject();
  const { summary, assignee, created, resolution } = issue.fields;
  const [edit, setEdit] = useKept<{ summary: string; parts: Part[]; before: string }>(`${root}/${issue.path.replace(/^\w+\//, "")}`);
  const waiting = !issue.id;
  const part = (at: number, change: (value: string) => string) =>
    setEdit((now) => now && { ...now, parts: now.parts.map((p, i) => (i === at ? { ...p, value: change(p.value) } : p)) });
  const save = async () => {
    if (edit && await onSave(withBody(setField(edit.before, "summary", edit.summary.trim()), fromParts(edit.parts)), edit.before)) setEdit(undefined);
  };

  return (
    <div
      className="issue-side"
      // A paste outside the boxes goes to the first one.
      onPaste={(e) => edit && pasteImages(root, e, (link) => part(0, (now) => join(split(now).text, [...split(now).links, link])))}
    >
      <div className="issue-head">
        <button className="card-action issue-back" title="Back to the list" aria-label="Back to the list" onClick={onBack}>{icons.log}</button>
        {typeMark(issue.fields.type)}
        <span className="hint">{issue.id || "new"}</span>
        {edit
          ? <input autoFocus value={edit.summary} aria-label="Summary" onChange={(e) => setEdit({ ...edit, summary: e.target.value })} />
          : <b>{summary}</b>}
        {!waiting && (edit
          ? (
            <>
              <button onClick={() => setEdit(undefined)}>Cancel</button>
              <button className="primary" disabled={!edit.summary.trim()} onClick={() => void save()}>Save</button>
            </>
          )
          : <button onClick={() => setEdit({ summary, parts: parts(issue.body), before: issue.text })}>Edit</button>)}
      </div>
      {waiting
        ? (
          <div className="git-bar issue-note">
            {icons.warning}
            <span>Only on this computer for now. It gets its number when it is sent.</span>
            <button onClick={onSend}>Send Now</button>
            <button onClick={onDiscard}>Delete</button>
          </div>
        )
        : (
          <div className="git-bar issue-fields">
            {template.fields.filter((f) => f.choices.length).map(({ name, choices }) => (
              <label key={name}>
                <span className="hint">{name[0].toUpperCase() + name.slice(1)}</span>
                <select
                  value={issue.fields[name]}
                  disabled={!!edit}
                  onChange={(e) => (name === "status" ? onStatus(e.target.value) : void onSave(setField(issue.text, name, e.target.value), issue.text))}
                >
                  {!choices.includes(issue.fields[name]) && <option>{issue.fields[name]}</option>}
                  {choices.map((c) => <option key={c} value={c}>{name === "status" ? statusName(c) : c}</option>)}
                </select>
              </label>
            ))}
            <span className="hint">{[created && `Filed ${created}`, assignee, resolution].filter(Boolean).join(" · ")}</span>
          </div>
        )}
      {note && <div className="git-note">{note}</div>}
      {twice && <div className="git-note issue-note">{icons.warning}<span>Another issue is also number {issue.id}.</span></div>}
      {edit
        ? (
          <div className="issue-form">
            {edit.parts.map(({ title, value }, at) => <Box key={at} root={root} title={title || "Text"} rows={at ? 3 : 6} value={value} onChange={(change) => part(at, change)} />)}
            <span className="hint">{K("⌘V adds a screenshot to the box you are in.")}</span>
          </div>
        )
        : (
          <MarkdownPreview
            path={`${root}/${issue.path}`}
            source={issue.body}
            read={(src) => {
              const name = imageName(src);
              return name ? issuesImage(root, name) : undefined;
            }}
          />
        )}
    </div>
  );
}
