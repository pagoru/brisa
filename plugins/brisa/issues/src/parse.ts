/** Issue files: front matter with one `name: value` per line, then `## ` sections. The template says which. */
export type File = { path: string; text: string };
export type Issue = File & { id: string; fields: Record<string, string>; body: string };
export type Section = { title: string; help: string; bugsOnly: boolean };
export type Template = { fields: { name: string; value: string; choices: string[] }[]; sections: Section[] };

const HEAD = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

const plain = (value: string) => {
  // Some keep the template's note after the value.
  if (!/^".*"$/.test(value)) return value.replace(/\s+#.*$/, "");
  try {
    return String(JSON.parse(value));
  } catch {
    return value.slice(1, -1);
  }
};
/** Quoted only where YAML would read the bare text as something else. */
const quoted = (value: string) => (value === "" || /^[\s\d"'#&*!|>%@`{[?-]|: |:$| #/.test(value) ? JSON.stringify(value) : value);

const lines = (text: string) =>
  (HEAD.exec(text)?.[1] ?? "").split(/\r?\n/).flatMap((line) => {
    const [, name, value] = /^(\w+):\s*(.*)$/.exec(line) ?? [];
    return name ? [{ name, value }] : [];
  });

export function parseIssue({ path, text }: File): Issue {
  const fields = Object.fromEntries(lines(text).map(({ name, value }) => [name, plain(value.trim())]));
  return { path, text, fields, id: fields.id ?? "", body: text.replace(HEAD, "").trim() };
}

/** `status: open  # open | done` gives a field its choices. */
export function parseTemplate(text: string): Template {
  const fields = lines(text).map(({ name, value }) => {
    const [, first, note] = /^("[^"]*"|[^#]*?)\s*(?:#\s*(.*))?$/.exec(value) ?? [, value, ""];
    return { name, value: plain(first ?? ""), choices: note ? note.split("|").map((c) => c.trim().split(" ")[0]) : [] };
  });
  const sections = text.replace(HEAD, "").split(/^## /m).slice(1).map((part) => {
    const at = part.indexOf("\n");
    const help = part.slice(at + 1).trim();
    return { title: part.slice(0, at).trim(), help, bugsOnly: /\(bugs\b/.test(help) };
  });
  return { fields, sections };
}

/** One that the issue does not have yet goes last. */
export const setField = (text: string, name: string, value: string) =>
  text.replace(HEAD, (head) => {
    const line = new RegExp(`^${name}:.*$`, "m"), next = `${name}: ${quoted(value)}`;
    return line.test(head) ? head.replace(line, () => next) : head.replace(/\n---(\s*)$/, (_, end) => `\n${next}\n---${end}`);
  });

export const withBody = (text: string, body: string) => `${HEAD.exec(text)?.[0] ?? ""}\n${body.trim()}\n`;

export type Part = { title: string; value: string };
/** A body as one box for each `## ` section, and one for what comes before them. */
export function parts(body: string): Part[] {
  const [before, ...rest] = body.split(/^## /m);
  const sections = rest.map((part) => {
    const at = `${part}\n`.indexOf("\n");
    return { title: part.slice(0, at).trim(), value: part.slice(at + 1).trim() };
  });
  return before.trim() || !sections.length ? [{ title: "", value: before.trim() }, ...sections] : sections;
}
export const fromParts = (list: Part[]) => list.map(({ title, value }) => (title ? `## ${title}\n\n${value.trim()}` : value.trim())).join("\n\n");

/** A new issue's text, without its number: that is given when it is sent. */
export function write(template: Template, fields: Record<string, string>, sections: Record<string, string>) {
  const head = template.fields.map(({ name }) => `${name}: ${name === "id" ? '""' : quoted(fields[name] ?? "")}`).join("\n");
  const body = template.sections.map(({ title }) => `## ${title}\n\n${sections[title]?.trim() || "n/a"}`).join("\n\n");
  return `---\n${head}\n---\n\n${body}\n`;
}

export const CLOSED = ["done", "wontfix", "duplicate"];
export const GROUPS = [["in-progress", "In Progress"], ["open", "Open"], ["done", "Done"], ["wontfix", "Won’t Fix"], ["duplicate", "Duplicate"]] as const;
export const statusName = (status: string) => GROUPS.find(([id]) => id === status)?.[1] ?? status;

/** Open ones as agents pick them: priority, then number. Closed ones from the newest. */
export const sorted = (issues: Issue[], status: string) =>
  [...issues].sort((a, b) =>
    CLOSED.includes(status) ? b.id.localeCompare(a.id) : (a.fields.priority ?? "").localeCompare(b.fields.priority ?? "") || a.id.localeCompare(b.id)
  );

/** Every word has to be in the issue somewhere; a field's exact value (`p1`, `bug`) looks only at the fields. */
export function matches(issue: Issue, query: string) {
  const { type, status, priority, area, assignee, summary } = issue.fields;
  const values = [type, status, priority, area, assignee].map((v) => (v ?? "").toLowerCase());
  const text = `${issue.id} ${summary} ${issue.body}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => values.includes(word) || (!/^p\d$/.test(word) && text.includes(word)));
}
