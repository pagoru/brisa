/** The language servers Brisa can run. To add one: an entry here, and its program in app/core/src/languages.rs. */
import type { Manifest } from "../backend.ts";
import { isPhp, PHP_EXTENSIONS } from "../php/files";
import type { Key, Values } from "../settings/schema.ts";

/** Reads a setting. */
type Read = <K extends Key>(key: K) => Values[K];

export type Server = {
  /** As app/core/src/languages.rs knows it, and in its settings, `languages.<id>.*`. */
  id: "rust" | "php";
  name: string;
  /** The protocol's name for the language. */
  language: string;
  handles: (path: string) => boolean;
  /** The file that says a project uses the language. */
  manifest: string;
  /** Not told about when it is not installed: the editor is useful without it. */
  optional?: boolean;
  /** How to get it, shown when it does not start. */
  install: string;
  options: (manifests: Manifest[], setting: Read) => unknown;
  /** What it is told when it asks for the settings of a section, for servers that ask. */
  configuration?: (section: string, setting: Read, phpVersion: string) => unknown;
  /** Wants to know the version of the project's PHP. */
  php?: boolean;
  /** Whether a symbol may be renamed to this. */
  isName: (name: string) => boolean;
};

const RUST_WORDS = new Set(
  ("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub " +
    "ref return self Self static struct super trait true type unsafe use where while abstract become box do final gen macro " +
    "override priv try typeof unsized virtual yield _").split(" "),
);

/** Cargo finds the members of a workspace itself, so only its top manifest is given. */
export function cargoProjects(manifests: Manifest[]) {
  const all = manifests.filter((m) => m.name === "Cargo.toml");
  const workspaces = all.filter((m) => /^\s*\[workspace[\].]/m.test(m.content));
  return all.filter((m) => !workspaces.some((w) => m.dir.startsWith(`${w.dir}/`))).map((m) => `${m.dir}/Cargo.toml`);
}

export const servers: Server[] = [
  {
    id: "rust",
    name: "rust-analyzer",
    language: "rust",
    handles: (path) => path.endsWith(".rs"),
    manifest: "Cargo.toml",
    install: "Install it with `rustup component add rust-analyzer`, then retry.",
    // Brisa does not report file changes, so the server watches the disk itself.
    options: (manifests, setting) => ({
      linkedProjects: cargoProjects(manifests),
      files: { watcher: "server" },
      checkOnSave: setting("languages.rust.checkOnSave"),
      check: { command: setting("languages.rust.checkCommand") },
      cargo: setting("languages.rust.allFeatures") ? { features: "all" } : {},
    }),
    isName: (name) => /^[\p{XID_Start}_]\p{XID_Continue}*$/u.test(name) && !RUST_WORDS.has(name),
  },
  {
    id: "php",
    name: "PHP language server",
    language: "php",
    handles: isPhp,
    manifest: "composer.json",
    optional: true,
    install: "Install Intelephense (`npm install -g intelephense`) or phpactor, then retry.",
    options: () => ({}),
    php: true,
    configuration: (section, setting, found) => {
      if (section !== "intelephense") return null;
      const phpVersion = setting("languages.php.version") || found;
      // It only reads *.php and *.phtml by itself.
      const files = { associations: PHP_EXTENSIONS.map((extension) => `*.${extension}`) };
      return { files, ...(phpVersion ? { environment: { phpVersion } } : {}) };
    },
    isName: (name) => /^\$?[\p{ID_Start}_]\p{ID_Continue}*$/u.test(name),
  },
];

export const serverFor = (path: string) => servers.find((server) => server.handles(path));
