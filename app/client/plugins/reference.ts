/** The API of plugins as data, for the API panel. `node app/plugin-api.mjs` makes it from docs/plugins. */
export type Param = { name: string; type: string; optional?: boolean };
export type Entry = {
  /** Such as "files.list", "ui.Row" or "basics.useValue". */
  id: string;
  name: string;
  kind: "call" | "value" | "component" | "helper" | "hook" | "event";
  code: string;
  doc?: string;
  params?: Param[];
  /** What it asks for in `permissions`. */
  needs?: string;
  rust?: string;
  rustDoc?: string;
  /** Its page in docs/plugins. */
  page: string;
  example: string;
};
export type Group = { id: string; label: string; entries: Entry[] };
export type Reference = { groups: Group[]; types: Record<string, { code: string; doc: string }> };

let read: Promise<Reference> | undefined;
export const readReference = () => (read ??= import("./api/reference.json").then((it) => it.default as Reference));

const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** The groups with what all the words name, those with it in their name first. */
export function searchReference(groups: Group[], text: string): Group[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  const named = (it: Entry) => Number(it.name.toLowerCase().includes(words[0]));
  return groups.flatMap((group) => {
    const entries = group.entries.filter((it) => {
      const all = `${group.label} ${it.id} ${it.doc ?? ""} ${it.rust ?? ""} ${it.kind}`.toLowerCase();
      return words.every((word) => all.includes(word));
    });
    return entries.length ? [{ ...group, entries: entries.sort((a, b) => named(b) - named(a)) }] : [];
  });
}

export const rustName = (it: Entry) => /fn (\w+)/.exec(it.rust ?? "")?.[1];

/** How the call looks in Rust, with the names of what goes in. */
export function rustExample(group: Group, it: Entry): string | undefined {
  if (!it.rust) return;
  const inside = /\((.*)\)(?: ->|$)/.exec(it.rust)?.[1] ?? "";
  const args = inside.split(/, (?=\w+: )/).filter((arg) => arg && !/^(&?self|mut self)/.test(arg)).map((arg) => (/Fn/.test(arg) ? `move |${/Fn\w*\(\w/.test(arg) ? "it" : ""}| …` : arg.split(":")[0]));
  const where = group.id === "ui" ? "ui::" : group.id === "basics" ? "brisa." : `brisa.${snake(group.id)}().`;
  return `${where}${rustName(it)}(${args.join(", ")})${/-> Result/.test(it.rust) ? "?" : ""}`;
}

/** Its whole name, as code says it. */
export function fullName(group: Group, it: Entry) {
  if (["basics", "ui"].includes(group.id) || it.kind === "hook" || it.kind === "event") return it.name;
  return `${group.id.replace(/^from:/, "")}.${it.name}`;
}
