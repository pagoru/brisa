/**
 * Tailwind class names from the project's own installed `tailwindcss` (v3 and v4), found near the file.
 * Nothing here runs unless the package is installed and set up; otherwise it answers `null` and stays quiet.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Sheet } from "./stylesheets.ts";

export type Index = {
  /** Changes when the package, its config or its CSS entry changes. */
  stamp: string;
  version: string;
  names: string[];
  /** Variants with their colon: `hover:`, `md:`, `group-hover:`. */
  variants: string[];
  /** The CSS of one class, for the completion's detail. */
  css: (name: string) => string | null;
};

const CONFIGS = ["tailwind.config.js", "tailwind.config.cjs", "tailwind.config.mjs", "tailwind.config.ts"];

const time = (file: string) => {
  try {
    return String(statSync(file).mtimeMs);
  } catch {
    return "-";
  }
};

/** The nearest folder at or above `from`, no higher than `root`, where `test` holds. */
export function upFrom(from: string, root: string, test: (dir: string) => boolean) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (test(dir)) return dir;
    if (dir === resolve(root) || dirname(dir) === dir) return;
  }
}

const inside = (dir: string, parent: string) => dir === parent || dir.startsWith(parent + sep);

/** What decides how a file's Tailwind is set up. `undefined` when it is not installed or not configured. */
export function locate(file: string, root: string, sheets: Sheet[]) {
  const dir = dirname(file);
  const installed = upFrom(dir, root, (d) => existsSync(join(d, "node_modules/tailwindcss/package.json")));
  if (!installed) return;
  let version = "";
  try {
    version = JSON.parse(readFileSync(join(installed, "node_modules/tailwindcss/package.json"), "utf8")).version;
  } catch {
    return;
  }
  const major = Number(version.split(".")[0]);
  // The nearest package of the file: its own setup wins over one higher up.
  const pkg = upFrom(dir, root, (d) => existsSync(join(d, "package.json"))) ?? root;
  if (major === 4) {
    const entries = sheets
      .filter((s) => s.tailwindEntry && inside(dirname(s.file), pkg))
      .map((s) => ({ s, far: relative(dirname(file), dirname(s.file)).split(sep).filter((p) => p).length }))
      .sort((a, b) => a.far - b.far || a.s.file.length - b.s.file.length);
    return entries[0] && { major, installed, version, entry: entries[0].s.file };
  }
  if (major === 3) {
    const config = upFrom(dir, root, (d) => CONFIGS.some((n) => existsSync(join(d, n))));
    const found = config && CONFIGS.map((n) => join(config, n)).find(existsSync);
    // No config file still works when a stylesheet pulls Tailwind in.
    if (!found && !sheets.some((s) => s.tailwindDirective && inside(dirname(s.file), pkg))) return;
    return { major, installed, version, config: found };
  }
}

export type Setup = NonNullable<ReturnType<typeof locate>>;

export const stampOf = (s: Setup) =>
  [s.installed, s.version, s.entry ?? s.config ?? "", time(s.entry ?? s.config ?? "")].join("|");

const GROUP_STATES = ["hover", "focus", "focus-within", "focus-visible", "active", "disabled", "checked", "first", "last", "odd", "even", "open"];

/** `hover:`, `md:`, `group-hover:` from the variants a v4 design system lists. */
function variantsV4(system: any) {
  // Values of these are states and sizes; the others (`has-`, `nth-`, `data-`) need an argument.
  const expand = new Set(["group", "peer", "max", "min", "@max", "@min", "aria"]);
  const out = new Set<string>();
  for (const v of system.getVariants() as { name: string; values: string[]; hasDash: boolean }[]) {
    if (v.name === "*" || v.name === "**") continue;
    if (!v.values.length) out.add(`${v.name}:`);
    else if (expand.has(v.name)) {
      const states = v.name === "group" || v.name === "peer";
      for (const value of v.values) if (!states || GROUP_STATES.includes(value)) out.add(`${v.name}-${value}:`);
    }
  }
  return [...out];
}

async function loadV4(setup: Setup): Promise<Index | null> {
  const need = createRequire(join(setup.installed, "package.json"));
  const tw = need("tailwindcss");
  const file = setup.entry!;
  const read = (path: string) => readFileSync(path, "utf8");
  const resolveSheet = (id: string, base: string) => {
    if (id === "tailwindcss" || id.startsWith("tailwindcss/")) {
      const rest = id === "tailwindcss" ? "index.css" : id.slice("tailwindcss/".length);
      const path = join(setup.installed, "node_modules/tailwindcss", /\.css$/.test(rest) ? rest : `${rest}.css`);
      return path;
    }
    if (/^\.\.?\//.test(id)) return resolve(base, id);
    try {
      return createRequire(join(base, "x.js")).resolve(id);
    } catch {
      return join(setup.installed, "node_modules", id);
    }
  };
  const load = (css: string, base: string) =>
    tw.__unstable__loadDesignSystem(css, {
      base,
      loadStylesheet: (id: string, from: string) => {
        const path = resolveSheet(id, from);
        return { path, base: dirname(path), content: read(path) };
      },
      loadModule: (id: string, from: string) => {
        // A plugin or config that cannot load is skipped; the rest of the classes still work.
        try {
          const found = createRequire(join(from, "x.js"))(id);
          return { path: id, base: from, module: found?.default ?? found };
        } catch {
          return { path: id, base: from, module: () => {} };
        }
      },
    });
  let system;
  try {
    system = await load(read(file), dirname(file));
  } catch {
    system = await load('@import "tailwindcss";', dirname(file));
  }
  const names = (system.getClassList() as [string, unknown][]).map(([name]) => name);
  return {
    stamp: stampOf(setup),
    version: setup.version,
    names,
    variants: variantsV4(system),
    css: (name) => {
      try {
        return system.candidatesToCss([name])[0]?.trim() || null;
      } catch {
        return null;
      }
    },
  };
}

async function loadV3(setup: Setup): Promise<Index | null> {
  const need = createRequire(join(setup.installed, "package.json"));
  const resolveConfig = need("tailwindcss/resolveConfig");
  const { createContext } = need("tailwindcss/lib/lib/setupContextUtils");
  const { generateRules } = need("tailwindcss/lib/lib/generateRules");
  let user: Record<string, unknown> = {};
  if (setup.config) {
    try {
      user = need("tailwindcss/loadConfig")(setup.config);
    } catch {
      user = {};
    }
  }
  // Nothing is scanned: only the config decides which classes exist.
  const context = createContext(resolveConfig({ ...user, content: [] }));
  const variants = [...(context.variantMap as Map<string, unknown>).keys()].filter((v) => !/^[*@]/.test(v));
  return {
    stamp: stampOf(setup),
    version: setup.version,
    names: context.getClassList() as string[],
    variants: [
      ...variants.map((v) => `${v}:`),
      ...["group", "peer"].flatMap((p) => GROUP_STATES.map((s) => `${p}-${s}:`)),
    ],
    css: (name) => {
      try {
        const rules = generateRules(new Set([name]), context) as [unknown, { toString(): string }][];
        return rules.map(([, node]) => String(node).replace(/\n {4}/g, "\n  ")).join("\n\n") || null;
      } catch {
        return null;
      }
    },
  };
}

/** Loaded classes per set-up, kept until the files that decide them change. */
export class Tailwind {
  private cache = new Map<string, { stamp: string; index: Promise<Index | null> }>();

  /** The classes of a setup, loaded again only when its package, config or CSS entry changed. */
  async index(setup: Setup): Promise<Index | null> {
    const key = [setup.installed, setup.entry ?? setup.config ?? ""].join("|");
    const stamp = stampOf(setup);
    const old = this.cache.get(key);
    if (old?.stamp === stamp) return old.index;
    const index = (setup.major === 4 ? loadV4(setup) : loadV3(setup)).catch((e) => {
      console.error("tailwind classes:", e);
      return null;
    });
    this.cache.set(key, { stamp, index });
    return index;
  }
}
