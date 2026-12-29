/** A new issue. Its fields, their choices and its sections come from the branch's TEMPLATE.md. */
import { useEffect, useRef } from "react";
import { icons } from "@brisa/parts/icons";
import { K } from "@brisa/parts/keys";
import { isMod } from "@brisa/parts/keys";
import { useProject } from "@brisa/parts/project";
import { ImageBar, useImages, without } from "./images";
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
  /** The section that images go into: the last one that had the focus, or else the first. */
  const section = useRef("");
  const into = () => section.current || template.sections[0]?.title || "";
  const all = Object.values(draft?.sections ?? {}).join("\n");
  const pictures = useImages(root, draft?.sections[into()] ?? "", (change) =>
    onDraft((now) => {
      if (!now) return now;
      const title = into();
      return { ...now, sections: { ...now.sections, [title]: change(now.sections[title] ?? "") } };
    }));
  if (!draft) return <div className="issue-side" />;
  const { fields, sections } = draft;
  const bug = fields.type === "bug";
  const asked = template.sections.filter((s) => bug || !s.bugsOnly);
  const ready = !!fields.summary.trim() && !busy;
  const create = () => {
    const kept = Object.fromEntries(asked.map((s) => [s.title, sections[s.title] ?? ""]));
    onCreate(write(template, { ...fields, summary: fields.summary.trim() }, kept));
  };

  return (
    <form
      className="issue-side"
      {...pictures.zone}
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
          <label key={title}>
            {title}
            <textarea
              rows={i ? 3 : 6}
              value={sections[title] ?? ""}
              placeholder={help}
              onPaste={pictures.field.onPaste}
              onSelect={pictures.field.onSelect}
              onFocus={(e) => (section.current = title, pictures.field.onSelect(e))}
              onChange={(e) => onDraft({ ...draft, sections: { ...sections, [title]: e.target.value } })} />
          </label>
        ))}
      </div>
      <ImageBar
        root={root}
        images={{
          ...pictures,
          // One can be in any section.
          remove: (name) => onDraft((now) => now && { ...now, sections: Object.fromEntries(Object.entries(now.sections).map(([title, text]) => [title, without(text, name)])) }),
        }}
        text={all}
      />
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
