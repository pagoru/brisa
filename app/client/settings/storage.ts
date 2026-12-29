/** What Settings > Storage lists: the texts of each item, its place, and what Clear all takes. */
import type { StorageItem } from "../backend";
import { sorted } from "./order";

export type Entry = StorageItem & {
  name: string;
  text?: string;
  /** Asked before clearing, after how much it frees. Without it, clearing just happens. */
  ask?: string;
  badge?: [label: string, look: "" | "good"];
};
/** A row of the page. One with `items` folds them out and has no Clear of its own. */
export type Row = Entry & { items?: Entry[] };
export type Group = { id: string; title: string; about: string; rows: Row[] };

const TOOLS: Record<string, string> = { deno: "Deno", node: "Node", prettier: "Prettier", typescript: "TypeScript" };
/** The language of each server Brisa installs, by its id in `lsp/servers.ts`, and by name. */
export const SERVERS: Record<string, { id: string; language: string }> = {
  intelephense: { id: "php", language: "PHP" },
  "lua-language-server": { id: "lua", language: "Lua" },
  "pyright-langserver": { id: "python", language: "Python" },
  "rust-analyzer": { id: "rust", language: "Rust" },
};
const AGAIN = "until you install it again in Settings > Languages.";

export function size(bytes: number) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return bytes >= 1e3 ? `${Math.round(bytes / 1e3)} KB` : `${bytes} B`;
}

/** What clearing it frees. */
export const free = (it: StorageItem) => it.size - it.kept;
export const total = (list: StorageItem[], of = (it: StorageItem) => it.size) => list.reduce((sum, it) => sum + of(it), 0);
export const leaves = (groups: Group[]): Entry[] => groups.flatMap((group) => group.rows.flatMap((row) => row.items ?? [row]));

function server(it: StorageItem, running: (id: string) => boolean): Entry {
  const name = it.id.slice("server:".length);
  const { id, language } = SERVERS[name];
  const runs = it.used && running(id);
  return {
    ...it,
    name,
    badge: runs ? ["Running", "good"] : undefined,
    ask: `${runs ? "It is running and stops now. " : ""}${language} files lose what it gives, such as completion and problems, ${AGAIN}`,
  };
}

function runtime(it: StorageItem): Entry {
  const [tool, version] = it.id.slice("runtime:".length).split("/");
  const [first, ...more] = it.pinned;
  const who = more.length ? `${it.pinned.length} projects` : first;
  return {
    ...it,
    name: `${TOOLS[tool]} ${version}`,
    badge: who ? [`Pinned by ${who}`, "good"] : it.used ? ["Used by Brisa", "good"] : undefined,
    ask: [
      who && `${it.pinned.join(", ")} ${more.length ? "pin" : "pins"} this version. Brisa downloads it again when you open the project or a new terminal in it.`,
      it.used && `Brisa runs on it when a project pins no version. Without another one, such features stop ${AGAIN}`,
      !who && !it.used && "No recent project pins this version. Brisa downloads it again if one does.",
    ].filter(Boolean).join(" "),
  };
}

/** The page, from the sizes found. `running` tells whether the server of a language runs in this project. */
export function storageGroups(found: StorageItem[], project: string, running: (id: string) => boolean): Group[] {
  const row = (id: string, name: string, text: string, more: Partial<Row> = {}): Row[] => {
    const it = found.find((item) => item.id === id);
    return it ? [{ ...it, name, text, ...more }] : [];
  };
  const folded = (id: string, name: string, text: string, items: Entry[]): Row[] => [{
    id, name, text, items, path: items[0]?.path.replace(id === "servers" ? /[^/\\]+$/ : /[^/\\]+[/\\][^/\\]+$/, "") ?? "",
    size: total(items), kept: 0, open: 0, pinned: [], used: false, busy: false,
  }];
  const open = found.find((it) => it.id === "scratch")?.open ?? 0;
  // Newest version first, tools by name.
  const versions = sorted(found.filter((it) => it.id.startsWith("runtime:")), (it) => it.id.split("/")[1]).reverse();
  const groups: Group[] = [
    {
      id: "caches", title: "Caches", about: "Brisa fills these again as you work.",
      rows: [
        ...row("search", "Package search", "Searches on JSR and npm, and the packages they read. Kept for 24 hours."),
        ...row("problems", "Problems", "Errors and warnings of each project, so they show at once when it opens. Without them the next open checks every file."),
        ...row("scratch", "Scratch projects", "Temporary projects a crash left behind. The ones open in a window stay.", { badge: open ? [`${open} open`, ""] : undefined }),
        ...row("std", "Standard library index", "What each @std package exports. Building it again takes a few hundred requests."),
        ...row("maps", "TypeScript import maps", "One small file per TypeScript version."),
      ],
    },
    {
      id: "downloads", title: "Downloads", about: "These need the internet to come back.",
      rows: [
        ...folded("servers", "Language servers", "Installed from Settings > Languages. Install them there again after clearing.",
          sorted(found.filter((it) => it.id.startsWith("server:")).map((it) => server(it, running)), (it) => it.name)),
        ...folded("runtimes", "Runtimes", "Versions that a project’s brisa.json pins, or that Settings > Languages installed.",
          sorted(versions, (it) => it.id.split("/")[0]).map(runtime)),
        ...row("updates", "Update builds", "Brisa’s code and what it compiled to install updates and commits. Without it the next build starts over and takes longer.", {
          ask: "The next update or commit that is built on this computer downloads and compiles everything again, which takes several minutes.",
        }),
      ],
    },
    {
      id: "project", title: `This project · ${project}`, about: "Not part of Clear all. Open cards and layout are never cleared.",
      rows: [
        ...row("http", "HTTP responses", "The history of requests run from .http files.", { ask: "The saved responses of this project are gone for good." }),
        ...row("runs", "Workflow runs", "The last runs of each workflow and their logs.", { ask: "The run history of this project is gone for good. Runs still open in a card stay." }),
      ],
    },
    {
      id: "yours", title: "Your data", about: "Not part of Clear all.",
      rows: row("chrome", "Preview browser data", "Cookies, logins and local storage of the pages opened in Web Preview.", {
        ask: "You are signed out of every previewed page, and open previews reload.",
      }),
    },
  ];
  return groups.map((group) => ({ ...group, rows: sorted(group.rows, (it) => it.name) }));
}

/** What Clear all takes: caches, and downloads that nothing pins or runs on. */
export function clearable(groups: Group[]) {
  const of = (id: string) =>
    leaves(groups.filter((group) => group.id === id)).filter((it) => free(it) > 0 && !it.busy && !it.pinned.length && !(it.used && it.id.startsWith("runtime:")));
  return { caches: of("caches"), downloads: of("downloads") };
}

export function clearAllText({ caches, downloads }: ReturnType<typeof clearable>) {
  const servers = downloads.filter((it) => it.id.startsWith("server:")).map((it) => it.name);
  return [
    caches.length && `Caches, ${size(total(caches, free))}: Brisa fills them again as you work.`,
    downloads.length && `Downloads, ${size(total(downloads, free))}: they need the internet to come back.` +
      (servers.length ? ` Install ${new Intl.ListFormat("en").format(servers)} again in Settings > Languages.` : ""),
    "Kept: runtimes that a recent project pins or Brisa runs on, open scratch projects, this project’s history and preview browser data.",
  ].filter(Boolean).join("\n\n");
}
