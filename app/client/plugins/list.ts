/**
 * Every plugin that comes with Brisa: what the window has, in parts that can be turned off.
 * A new panel gets an entry here, and `project.ts` asks `allowed` before it opens. See docs/plugins/turning-off.md.
 */
import { keys, pageOf, type Key, type Values } from "../settings/schema";

export const GROUPS = ["Essentials", "Panels", "Window", "Databases", "Files", "Languages", "Services"] as const;
/** The settings that were a switch of their own before there were plugins, and still are. */
type Switch = { [K in Key]: Values[K] extends boolean ? K : never }[Key];

export type Plugin = {
  id: string;
  name: string;
  group: (typeof GROUPS)[number];
  about: string;
  /** What Brisa has with it and not without it. */
  adds: string[];
  /** Off when any of these is. */
  needs?: string[];
  /** The kinds of cards that go with it. */
  cards?: string[];
  /** Its button in the rail, by `railId`. */
  rail?: string;
  /** Its pages in Settings. A page of several goes with the last of them. */
  pages?: string[];
  /** Its switch. Without one, it is on unless `plugins.off` names it. */
  setting?: Switch;
  /** While it is off, these are as Brisa comes. What is in the files stays. */
  resets?: (key: Key) => boolean;
  /** What turning it off stops, said before. */
  stops?: string;
};

export const plugins: Plugin[] = [
  { id: "project", name: "Project", group: "Essentials", about: "The files and folders of the project",
    adds: ["Project panel", "The open file in the header"], cards: ["files"], rail: "files", pages: ["files"] },
  { id: "editor", name: "Editor", group: "Essentials", about: "The open files, to read and change",
    adds: ["Editor panel", "Find and replace, Go to Line, split view"], cards: ["empty", "editor"], rail: "empty", pages: ["editor", "languages", "files"],
    stops: "Its open files close. What you typed is kept, as when you close a tab." },
  { id: "terminal", name: "Terminal", group: "Essentials", about: "A terminal in the project folder",
    adds: ["Terminal panel"], cards: ["terminal"], rail: "terminal", pages: ["terminal"], stops: "Terminals and tasks that run stop." },
  { id: "git", name: "Git", group: "Essentials", about: "Branches, colors of changed files and fetching. Other plugins use it",
    adds: ["Branch menu in the header", "Colors of changed files in the Project panel", "Marks of changed lines in the editor", "Fetching in the background"], pages: ["git"] },
  { id: "changes", name: "Changes", group: "Essentials", about: "What changed since the last commit",
    adds: ["Changes panel, with commits and conflicts"], needs: ["git"], cards: ["changes"], rail: "changes" },
  { id: "log", name: "Log", group: "Essentials", about: "Commits and branches",
    adds: ["Log panel", "History of a file"], needs: ["git"], cards: ["log", "history"], rail: "log" },

  { id: "tasks", name: "Tasks", group: "Panels", about: "Tasks and scripts of deno.json and package.json",
    adds: ["Tasks panel", "The task and its run button in the header"], needs: ["terminal"], cards: ["tasks"], rail: "tasks" },
  { id: "issues", name: "Issues", group: "Panels", about: "Issues of the project and of GitHub",
    adds: ["Issues panel"], needs: ["git"], cards: ["issues"], rail: "issues" },
  { id: "preview", name: "Web Preview", group: "Panels", about: "The web page you are building",
    adds: ["Web Preview and Devtools panels"], cards: ["preview", "devtools"], rail: "preview", pages: ["preview"], setting: "preview.enabled" },
  { id: "problems", name: "Problems", group: "Panels", about: "Errors and warnings of the whole project",
    adds: ["Problems panel", "Counts below the Project panel", "Marks on files and tabs with problems", "The check of files that are not open"], cards: ["problems"], rail: "problems", pages: ["background"] },
  { id: "todo", name: "TODO", group: "Panels", about: "TODO and FIXME comments",
    adds: ["TODO panel", "Colors of those comments in the editor"], cards: ["todo"], rail: "todo" },
  { id: "stats", name: "Statistics", group: "Panels", about: "Lines of code by language", adds: ["Statistics panel"], cards: ["stats"], rail: "stats" },
  { id: "usage", name: "System Usage", group: "Panels", about: "CPU, GPU, memory and disk, with live bars",
    adds: ["System Usage panel", "Bars in the header and the rail"], cards: ["usage"], rail: "usage", pages: ["usage"], setting: "usage.enabled" },
  { id: "http", name: "HTTP Requests", group: "Panels", about: "Requests of the .http files",
    adds: ["HTTP Requests and Responses panels", "Run buttons in .http files"], cards: ["requests", "http"], rail: "http" },
  { id: "docker", name: "Docker", group: "Panels", about: "Services of the Compose files", adds: ["Docker panel"], cards: ["docker"], rail: "docker" },
  { id: "database", name: "Database", group: "Panels", about: "Tables and queries. Each kind of database is a plugin of its own",
    adds: ["Database, table and query panels"], cards: ["database", "dbtable", "dbquery"], rail: "database", pages: ["database"] },
  { id: "s3", name: "S3 Buckets", group: "Panels", about: "Files in S3, R2 and other object storage",
    adds: ["S3 Buckets panel"], cards: ["s3"], rail: "s3", pages: ["s3"], setting: "s3.enabled" },
  { id: "ai", name: "AI Completion", group: "Panels", about: "Completion with a language model",
    adds: ["AI Completion panel", "Suggestions in the editor"], needs: ["editor"], cards: ["ai"], rail: "ai", pages: ["ai"], setting: "ai.completion.enabled" },
  { id: "chat", name: "Chat", group: "Panels", about: "Encrypted messages with other people who use Brisa",
    adds: ["Chat panel"], needs: ["github"], cards: ["chat"], rail: "chat", pages: ["chat"], setting: "chat.enabled" },

  { id: "rail", name: "Rail", group: "Window", about: "A button for each panel, at the right, the left or the bottom",
    adds: ["The rail"], pages: ["rail"], setting: "rail.enabled" },
  { id: "appearance", name: "Appearance", group: "Window", about: "Theme, text size, glow and glass. Off is the look that Brisa comes with",
    adds: ["Theme, fonts, size and glow", "Colors of each project"], pages: ["appearance"],
    resets: (key) => key.startsWith("appearance.") && key !== "appearance.backgroundTasks" },
  { id: "keymap", name: "Keymap", group: "Window", about: "Other shortcuts, and your own. Off is the keys that Brisa comes with",
    adds: ["The Eclipse keymap", "Your own keys"], pages: ["keymap"], resets: (key) => key.startsWith("editor.keymap") },
  { id: "storage", name: "Storage", group: "Window", about: "What Brisa keeps on this computer, and clearing it. What is old is cleared without it too",
    adds: ["Sizes of caches and data, and clearing them"], pages: ["storage"] },
  { id: "views", name: "Views", group: "Window", about: "Saves which panels are open and where, to switch between them",
    adds: ["Views in the header"], pages: ["viewBar"] },
  { id: "search", name: "Search Everywhere", group: "Window", about: "Files, symbols, commands and text",
    adds: ["Search Everywhere, with ⇧⇧", "Find in Files"] },
  { id: "background", name: "Background Tasks", group: "Window", about: "What Brisa is doing, and what failed",
    adds: ["The list at the end of the rail, or messages without the rail"], rail: "background", pages: ["background"], setting: "appearance.backgroundTasks" },

  { id: "plugin-tools", name: "Plugin Tools", group: "Window", about: "For writing plugins: their log, a line to try things in, and the whole API",
    adds: ["Plugin Tools panel", "Plugin API panel, where every function can be run"], cards: ["plugin-tools", "plugin-api"] },

  { id: "mysql", name: "MySQL", group: "Databases", about: "MySQL and MariaDB in the Database panel", adds: [], needs: ["database"], setting: "database.mysql.enabled" },
  { id: "sqlite", name: "SQLite", group: "Databases", about: "SQLite files in the Database panel", adds: [], needs: ["database"], setting: "database.sqlite.enabled" },
  { id: "deno-krv", name: "Deno KRV", group: "Databases", about: "Deno KRV in the Database panel", adds: [], needs: ["database"], setting: "database.krv.enabled" },
  { id: "deno-kv", name: "Deno KV", group: "Databases", about: "Deno KV in the Database panel", adds: [], needs: ["database"], setting: "database.kv.enabled" },

  { id: "markdown", name: "Markdown", group: "Files", about: "Markdown files as a page, alone or beside their text", adds: ["Preview and split view of Markdown files"], needs: ["editor"] },
  { id: "archives", name: "Zip and Tar", group: "Files", about: "What is in an archive, without unpacking it", adds: ["Zip and tar files open as a list, and zip files as a project"], needs: ["editor"] },
  { id: "workflows", name: "GitHub Workflows", group: "Files", about: "Runs the workflows of the project on this computer",
    adds: ["Run in the menus of workflow files, and their history", "The last runs below the Project panel"], needs: ["terminal"] },

  { id: "typescript", name: "TypeScript", group: "Languages", about: "Errors, completion and types for TypeScript and JavaScript, with Deno or Node",
    adds: ["Errors, completion, hover, usages and renames", "Warnings for forgotten promises"], needs: ["editor"] },
  { id: "css-classes", name: "CSS Classes", group: "Languages", about: "Class names from the stylesheets of the project, and Tailwind",
    adds: ["Completion inside className", "From a class to its rules, and back"], needs: ["typescript"] },
  { id: "prettier", name: "Prettier", group: "Languages", about: "Formats web files, Markdown, JSON and YAML", adds: ["Reformat Code with ⌥⌘L, and formatting when you save"], needs: ["editor"] },
  { id: "rust", name: "Rust", group: "Languages", about: "Errors, completion and types with rust-analyzer", adds: ["Formatting with rustfmt"], needs: ["editor"], setting: "languages.rust.enabled" },
  { id: "php", name: "PHP", group: "Languages", about: "Errors, completion and types with Intelephense or phpactor", adds: ["Formatting with the language server"], needs: ["editor"], setting: "languages.php.enabled" },
  { id: "lua", name: "Lua", group: "Languages", about: "Errors, completion and types with lua-language-server", adds: ["Formatting with the language server"], needs: ["editor"], setting: "languages.lua.enabled" },
  { id: "python", name: "Python", group: "Languages", about: "Errors, completion and types with Pyright or basedpyright", adds: ["Formatting with Ruff or Black"], needs: ["editor"], setting: "languages.python.enabled" },
  { id: "packages", name: "Packages", group: "Languages", about: "Finds JSR and npm packages while you write an import", adds: [], needs: ["editor"], setting: "registry.enabled" },

  { id: "github", name: "GitHub", group: "Services", about: "Your GitHub account, for what needs it",
    adds: ["Signing in", "New Project from a repository", "Issues on GitHub"], pages: ["github"] },
  { id: "sync", name: "Settings Sync", group: "Services", about: "The same settings, views and plugins on all your computers. Off is only on this one",
    adds: ["Sync of settings, views and projects"], pages: ["sync"] },
  { id: "discord", name: "Discord", group: "Services", about: "Shows on Discord what you work on",
    adds: ["Your status on Discord"], pages: ["discord"], setting: "discord.enabled" },
];

export const byId = (id: string) => plugins.find((it) => it.id === id);

/** The names in `plugins.off`. Unknown ones are of another version of Brisa, and stay. */
export const offNames = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

type Read = Pick<Values, "plugins.off" | "plugins.removed" | Switch>;

/** Its own switch, whatever it needs. */
export const switchedOn = (it: Plugin, values: Read) => it.setting ? values[it.setting] : !offNames(values["plugins.off"]).has(it.id);

/** Whether it was uninstalled: Settings shows it in Browse. One that is on, as a project may ask for, is not. */
export const removedFrom = (it: Plugin, values: Read) => !switchedOn(it, values) && offNames(values["plugins.removed"]).has(it.id);

/** What is uninstalled with a plugin: all that needs it, on or off. */
export const goesWith = (id: string) => {
  const needs = (it: Plugin): boolean => (it.needs ?? []).some((need) => need === id || needs(byId(need)!));
  return plugins.filter(needs);
};

/** Whether a plugin is on, with all that it needs. */
export function pluginOn(id: string, values: Read): boolean {
  const it = byId(id);
  return !it || (switchedOn(it, values) && (it.needs ?? []).every((need) => pluginOn(need, values)));
}

/** It, and what it needs that is off: what to turn on for it to work. */
export function toTurnOn(id: string, values: Read): string[] {
  const it = byId(id);
  if (!it) return [];
  return [...new Set([...(it.needs ?? []).flatMap((need) => toTurnOn(need, values)), ...(switchedOn(it, values) ? [] : [id])])];
}

/** The plugins that are on and go off with this one. */
export const usersOf = (id: string, values: Read) => {
  const needs = (it: Plugin): boolean => (it.needs ?? []).some((need) => need === id || needs(byId(need)!));
  return plugins.filter((it) => needs(it) && pluginOn(it.id, values));
};

const ESSENTIALS = [...plugins.filter((it) => it.group === "Essentials").map((it) => it.id), "rail", "appearance", "keymap"];

/** What the first screen starts from. Without `ids`, it is all that is on when nothing is set. */
export const SETS: { id: string; name: string; about: string; ids?: string[] }[] = [
  { id: "essentials", name: "Essentials", about: "Files, an editor, a terminal and Git", ids: ESSENTIALS },
  { id: "web", name: "Web", about: "Tasks, a web preview, views, and TypeScript for Deno and Node",
    ids: [...ESSENTIALS, "storage", "views", "search", "background", "tasks", "preview", "problems", "typescript", "prettier", "css-classes", "packages", "markdown"] },
  { id: "everything", name: "Everything", about: "Every plugin of Brisa", ids: plugins.map((it) => it.id) },
];

export const idsOn = (values: Read) => plugins.filter((it) => pluginOn(it.id, values)).map((it) => it.id);

/** The plugins with one more, and what it needs, or without it and what needs it. */
export function picked(ids: string[], id: string, on: boolean): string[] {
  const needs = (of: string): string[] => [of, ...(byId(of)?.needs ?? []).flatMap(needs)];
  return on ? [...new Set([...ids, ...needs(id)])] : ids.filter((it) => !needs(it).includes(id));
}

/** What to set for exactly these to be on. Those that wait for one that is off keep their switch, to come back with it. Names in `plugins.off` that are of another version stay. */
export function choose(ids: string[], values: Read): { off: string; switches: [Switch, boolean][] } {
  const off = offNames(values["plugins.off"]), switches: [Switch, boolean][] = [];
  for (const it of plugins) {
    const on = ids.includes(it.id);
    if (!on && it.needs?.some((need) => !ids.includes(need))) continue;
    if (it.setting) values[it.setting] !== on && switches.push([it.setting, on]);
    else if (on) off.delete(it.id);
    else off.add(it.id);
  }
  return { off: [...off].join(" "), switches };
}

/** The settings in use: those that belong to a plugin that is off are as Brisa comes. */
export function inUse(values: Values, defaults: Values): Values {
  const off = plugins.filter((it) => it.resets && !pluginOn(it.id, values));
  if (!off.length) return values;
  const reset = (Object.keys(values) as Key[]).filter((key) => off.some((it) => it.resets!(key)));
  return { ...values, ...Object.fromEntries(reset.map((key) => [key, defaults[key]])) };
}

/** The kinds of cards that no plugin that is on has. */
export const cardsWithout = (values: Read) => plugins.filter((it) => !pluginOn(it.id, values)).flatMap((it) => it.cards ?? []);

/** The switches that Settings > Plugins shows in place of the page that they are for. */
export const pageSwitches = new Set<Key>(plugins.flatMap((it) => (it.setting && it.pages ? [it.setting] : [])));

/** With nothing but such a switch, as Chat, a page would be empty. */
const isBare = (page: string) => {
  const own = keys.filter((key) => pageOf(key) === page);
  return own.length > 0 && own.every((key) => pageSwitches.has(key));
};

/**
 * Whether Settings shows a page: not while all the plugins that it belongs to are off, nor with nothing on it.
 * `added` is for a page that an installed plugin put something on.
 */
export function pageOn(page: string, values: Read, added = false) {
  if (!added && isBare(page)) return false;
  const owners = plugins.filter((it) => it.pages?.includes(page));
  return !owners.length || owners.some((it) => pluginOn(it.id, values));
}

export const namesOf = (list: Plugin[]) => listed(list.map((it) => it.name));
export const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
