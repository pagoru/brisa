/** A new issue. Its fields, their choices and its sections come from the branch's TEMPLATE.md. */
import { useEffect } from "react";
import { icons } from "@brisa/parts/icons";
import { K } from "@brisa/parts/keys";
import { isMod } from "@brisa/parts/keys";
import { useProject } from "@brisa/parts/project";
import { Box, join, pasteImages, split } from "./images";
import { statusName, write, type Template } from "./parse";

export type Draft = { fields: Record<string, string>; sections: Record<string, string> };

/** Filled in by Brisa, or later. */
const NOT_ASKED = ["id", "status", "assignee", "resolution", "created", "summary"];

const fresh = ({ fields, sections }: Template): Draft => ({
  fields: { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), type: "feature", summary: "", created: new Date().toLocaleDateString("sv") },
  // Lines such as `- OS and version:` wait for an answer, so they are there to be completed. The rest is only a hint.
  sections: Object.fromEntries(sections.filter((s) => s.help.split("\n").every((l) => l.endsWith(":"))).map((s) => [s.title, s.help])),
});

type Props = {
  template: Template;
  draft?: Draft;
  onDraft: (draft: Draft | ((now?: Draft) => Draft | undefined)) => void;
  busy: boolean;
  offline: boolean;
  onCancel: () => void;
  onCreate: (text: string) => void;
};

export function IssueForm({ template, draft, onDraft, busy, offline, onCancel, onCreate }: Props) {
  useEffect(() => {
    if (!draft) onDraft(fresh(template));
  }, [draft]);
  const { root } = useProject();
  if (!draft) return <div className="issue-side" />;
  const { fields, sections } = draft;
  const bug = fields.type === "bug";
  const asked = template.sections.filter((s) => bug || !s.bugsOnly);
  const ready = !!fields.summary.trim() && !busy;
  const section = (title: string, change: (value: string) => string) =>
    onDraft((now) => now && { ...now, sections: { ...now.sections, [title]: change(now.sections[title] ?? "") } });
  const create = () => {
    const kept = Object.fromEntries(asked.map((s) => [s.title, sections[s.title] ?? ""]));
    onCreate(write(template, { ...fields, summary: fields.summary.trim() }, kept));
  };

  return (
    <form
      className="issue-side"
      // A paste outside the boxes, such as in the summary, goes to the first one.
      onPaste={(e) => asked[0] && pasteImages(root, e, (link) => section(asked[0].title, (now) => join(split(now).text, [...split(now).links, link])))}
      onSubmit={(e) => (e.preventDefault(), ready && create())}
      onKeyDown={(e) => {
        if (e.key === "Enter" && isMod(e.nativeEvent) && ready) e.preventDefault(), create();
      }}
    >
      <div className="issue-form">
        <label>
          Summary
          <input autoFocus value={fields.summary} placeholder={template.fields.find((f) => f.name === "summary")?.value} onChange={(e) => onDraft({ ...draft, fields: { ...fields, summary: e.target.value } })} />
        </label>
        <div className="issue-fields">
          {template.fields.filter((f) => f.choices.length && !NOT_ASKED.includes(f.name)).map(({ name, choices }) => (
            <label key={name}>
              <span className="hint">{name[0].toUpperCase() + name.slice(1)}</span>
              <select value={fields[name]} onChange={(e) => onDraft({ ...draft, fields: { ...fields, [name]: e.target.value } })}>
                {choices.map((c) => <option key={c} value={c}>{name === "status" ? statusName(c) : c}</option>)}
              </select>
            </label>
          ))}
        </div>
        {asked.map(({ title, help }, i) => (
          <Box key={title} root={root} title={title} rows={i ? 3 : 6} value={sections[title] ?? ""} placeholder={help} onChange={(change) => section(title, change)} />
        ))}
        <span className="hint">{K("⌘V adds a screenshot to the box you are in.")}</span>
      </div>
      <div className="git-bar issue-foot">
        {offline && icons.warning}
        <span className="hint">{offline ? "Offline: it is kept here and sent later." : "Markdown. What you leave empty is written as n/a."}</span>
        <span className="git-gap" />
        <button type="button" onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={!ready} title={K("⌘↩")}>{busy ? "Creating…" : "Create Issue"}</button>
      </div>
    </form>
  );
}
