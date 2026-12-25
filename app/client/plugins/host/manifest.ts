/** Reading plugin.json, which says what a plugin is before any of its code runs. See docs/plugins/manifest.md. */

export type FilePermission = "read" | "write" | "anywhere";
export type PermissionMap = {
  files?: FilePermission;
  run?: string[] | "any";
  net?: string[] | "any";
  git?: "read" | "write";
  github?: "read" | "write";
  preview?: "control";
  clipboard?: boolean;
  secrets?: boolean;
  settings?: "write";
  projects?: boolean;
};
export type Manifest = {
  id: string;
  name: string;
  version: string;
  about: string;
  icon?: string;
  main?: string;
  core?: string;
  requires: Record<string, string>;
  optional: Record<string, string>;
  permissions: PermissionMap;
  changes: Record<string, string>;
  start: "needed" | "always";
  on: string[];
  panels: { id: string; title: string; icon?: string }[];
  commands: { id: string; title: string; keys?: string }[];
  themes: { id: string; name: string; base: string; colors: Record<string, string>; code?: Record<string, string> }[];
  offer: string[];
  systems: string[];
};

export const API_VERSION = "1";
const ID = /^[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
/** What each permission may be: one of these words, a list of names, or true. */
const PERMISSIONS: Record<keyof PermissionMap, readonly string[] | "list" | true> = {
  files: ["read", "write", "anywhere"],
  run: "list",
  net: "list",
  git: ["read", "write"],
  github: ["read", "write"],
  preview: ["control"],
  clipboard: true,
  secrets: true,
  settings: ["write"],
  projects: true,
};

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((it) => typeof it === "string");

/** What is wrong with the permissions, in words. */
function wrongPermissions(value: Record<string, unknown>) {
  return Object.entries(value).flatMap(([name, given]) => {
    const kind = PERMISSIONS[name as keyof PermissionMap];
    if (!kind) return [`There is no permission “${name}”`];
    if (kind === true) return given === true ? [] : [`The permission “${name}” is true, or not there`];
    if (kind === "list") return given === "any" || isTexts(given) ? [] : [`The permission “${name}” is a list of names, or "any"`];
    return kind.includes(given as string) ? [] : [`The permission “${name}” is one of ${kind.map((it) => `"${it}"`).join(", ")}`];
  });
}

/** The manifest, or what is wrong with it. `folder` is the name that the id has to match. */
export function readManifest(text: string | undefined, folder: string): { manifest?: Manifest; problems: string[] } {
  if (text === undefined) return { problems: ["There is no plugin.json"] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { problems: [`plugin.json: ${(e as Error).message}`] };
  }
  if (!isObject(raw)) return { problems: ["plugin.json is not an object"] };
  const problems: string[] = [];
  const say = (wrong: unknown, message: string) => void (wrong && problems.push(message));
  const { id, name, about, version, brisa } = raw;
  say(typeof id !== "string" || !ID.test(id), "The id has small letters, digits and - only");
  say(typeof id === "string" && ID.test(id) && id !== folder, `The id is “${id}”, but its folder is called “${folder}”`);
  say(typeof name !== "string" || !name.trim() || name.length > 30, "The name has 1 to 30 characters");
  say(typeof about !== "string" || !about.trim() || about.length > 80, "“about” has 1 to 80 characters");
  say(typeof version !== "string" || !VERSION.test(version), "The version is like 1.2.3");
  say(brisa !== API_VERSION, `“brisa” is the version of the API: "${API_VERSION}"`);
  for (const key of ["main", "core", "icon"]) say(raw[key] !== undefined && typeof raw[key] !== "string", `“${key}” is text`);
  for (const key of ["requires", "optional", "permissions", "changes"]) say(raw[key] !== undefined && !isObject(raw[key]), `“${key}” is an object`);
  for (const key of ["on", "offer", "systems"]) say(raw[key] !== undefined && !isTexts(raw[key]), `“${key}” is a list of texts`);
  for (const key of ["panels", "commands", "themes"]) {
    const list = raw[key];
    say(list !== undefined && !(Array.isArray(list) && list.every((it) => isObject(it) && typeof it.id === "string")), `“${key}” is a list of objects with an id`);
  }
  if (isObject(raw.permissions)) problems.push(...wrongPermissions(raw.permissions));
  say(!["main", "core", "themes"].some((key) => raw[key]), "It needs a “main”, a “core” or “themes”");
  if (problems.length) return { problems };
  return {
    problems,
    manifest: {
      requires: {}, optional: {}, permissions: {}, changes: {}, on: [], panels: [], commands: [], themes: [], offer: [], systems: [],
      ...raw as Partial<Manifest>,
      start: raw.start === "always" ? "always" : "needed",
    } as Manifest,
  };
}

const list = (names: string[]) => names.join(", ");

/** The permissions in plain words, as people see them before they turn a plugin on. */
export function permissionWords({ files, run, net, git, github, preview, clipboard, secrets, settings, projects }: PermissionMap): string[] {
  const words = [
    files && { read: "Read the files of the project", write: "Read and change the files of the project", anywhere: "Read and change any file of this computer" }[files],
    run && (run === "any" ? "Run any program" : `Run ${list(run)}`),
    net && (net === "any" ? "Connect to any address" : `Connect to ${list(net)}`),
    git && (git === "write" ? "Change the Git repository" : "See the Git repository"),
    github && (github === "write" ? "Use your GitHub account, also to change things" : "See what your GitHub account sees"),
    preview && "Control the page in Web Preview",
    clipboard && "Read the clipboard",
    secrets && "Keep passwords in your keychain",
    settings && "Change settings of Brisa and other plugins",
    projects && "See and open other projects",
  ];
  return words.filter((it) => typeof it === "string");
}

/** What the panels of Brisa that it names let it do. */
const THROUGH: Record<string, string> = {
  database: "Read your databases, and change them when you say yes",
  s3: "Read and change the files in your buckets",
  docker: "Start and stop the services of Docker Compose",
  http: "Send requests with your environments",
  workflows: "Run workflows",
  issues: "Read and change the issues of the project",
  todo: "Read the TODO comments of the project",
};
/** Everything that people agree to. */
export const agreesTo = ({ permissions, requires, optional }: Manifest) =>
  [...permissionWords(permissions), ...Object.entries(THROUGH).flatMap(([id, words]) => (id in requires || id in optional ? [words] : []))];

/** Whether a host is in a list such as `["api.github.com", "*.example.com"]`. */
export const hostAllowed = (host: string, allowed: string[] | "any" | undefined) =>
  allowed === "any" || !!allowed?.some((it) => (it.startsWith("*.") ? host.endsWith(it.slice(1)) : host === it));

/** Whether the permissions allow something, with everything that a stronger one brings. */
export function allows(permissions: PermissionMap, name: string, value?: string): boolean {
  if (name === "files") {
    const order = ["read", "write", "anywhere"];
    return !!permissions.files && order.indexOf(permissions.files) >= order.indexOf(value ?? "read");
  }
  if (name === "git" || name === "github") return permissions[name] === "write" || (permissions[name] === "read" && (value ?? "read") === "read");
  if (name === "run") return permissions.run === "any" || (value === undefined ? !!permissions.run : !!permissions.run?.includes(value));
  if (name === "net") return value === undefined ? !!permissions.net : hostAllowed(value, permissions.net);
  return !!permissions[name as keyof PermissionMap];
}
