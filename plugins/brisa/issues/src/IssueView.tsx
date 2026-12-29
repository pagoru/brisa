/** One issue: its fields as menus and its text as Markdown, or as source while it is edited. */
import { MarkdownPreview } from "@brisa/parts/markdown/MarkdownPreview";
import { icons } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { useKept } from "./kept";
import { typeMark } from "./marks";
import { ImageBar, imageName, useImages } from "./images";
import { issuesImage } from "./api";
import { setField, statusName, withBody, type Issue, type Template } from "./parse";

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
  const [edit, setEdit] = useKept<{ summary: string; body: string; before: string }>(`${root}/${issue.path.replace(/^\w+\//, "")}`);
  const waiting = !issue.id;
  const pictures = useImages(root, edit?.body ?? "", (change) => edit && setEdit((now) => now && { ...now, body: change(now.body) }));
  const save = async () => {
    if (edit && await onSave(withBody(setField(edit.before, "summary", edit.summary.trim()), edit.body), edit.before)) setEdit(undefined);
  };

  return (
    <div className="issue-side" {...pictures.zone}>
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
          : <button onClick={() => setEdit({ summary, body: issue.body, before: issue.text })}>Edit</button>)}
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
          <>
            <textarea className="issue-source" value={edit.body} aria-label="Issue text" spellCheck={false} {...pictures.field} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            <ImageBar root={root} images={pictures} text={edit.body} />
          </>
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
