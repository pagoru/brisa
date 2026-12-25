// Checks the plugins in plugins/, and builds what people install from them. .github/workflows/plugins.yml runs it.
// node app/plugins.mjs check [--since <commit>] [id…]
// node app/plugins.mjs cores [--had <index.json of the last time>]   says which ones have Rust to build
// node app/plugins.mjs core <folder> <id>                            builds the Rust of one
// node app/plugins.mjs build <folder> [--had <index.json>] [--cores <folder with what core built>]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readManifest } from "./client/plugins/host/manifest.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const all = join(root, "plugins");
const work = join(root, "plugins", "target");
/** The packages that Brisa gives to plugins. */
const given = readFileSync(join(root, "app/client/plugins/host/given.ts"), "utf8");
const LARGEST = 2_000_000;
const SKIPPED = ["node_modules", "target", "dist", "vendor"];

const [task, ...rest] = process.argv.slice(2);
const option = (name) => {
  const at = rest.indexOf(name);
  return at < 0 ? undefined : rest.splice(at, 2)[1];
};
const run = (program, args, more = {}) => execFileSync(program, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...more });
/** `brisa` has the panels of Brisa, which are built with it. */
const ids = () => readdirSync(all, { withFileTypes: true }).filter((it) => it.isDirectory() && it.name !== "brisa" && !it.name.startsWith(".") && !SKIPPED.includes(it.name)).map((it) => it.name);
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

/** The files of a plugin by path, without what is built. */
function filesOf(id, at = "") {
  return readdirSync(join(all, id, at), { withFileTypes: true }).flatMap((it) => {
    const path = at + it.name;
    if (it.isDirectory()) return SKIPPED.includes(it.name) || it.name.startsWith(".") ? [] : filesOf(id, `${path}/`);
    return [path];
  });
}

/** The Rust half, built as Brisa builds it. Gives the path of the file. */
function core(id) {
  mkdirSync(join(all, ".cargo"), { recursive: true });
  writeFileSync(join(all, ".cargo", "config.toml"), `[build]
target = "wasm32-wasip1"
target-dir = "target"

[patch.crates-io]
brisa-api = { path = "../app/brisa-api" }

[profile.release]
opt-level = 2
panic = "abort"
strip = "debuginfo"
`);
  const said = run("cargo", ["build", "--release", "--message-format=json-render-diagnostics"], { cwd: join(all, id, "core"), maxBuffer: 1 << 28 });
  const files = said.split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((it) => it.reason === "compiler-artifact").flatMap((it) => it.filenames);
  const file = files.findLast((path) => path.endsWith(".wasm"));
  if (!file) throw new Error("Its Cargo.toml needs [lib] with crate-type = [\"cdylib\"]");
  return file;
}

/** Who may change a plugin, as they were before the change. */
function ownersOf(id, since) {
  try {
    return run("git", ["show", `${since}:plugins/${id}/OWNERS`], { stdio: "pipe" }).split(/\s+/).filter(Boolean).map((it) => it.replace(/^@/, "").toLowerCase());
  } catch {
    // It is new.
    return [];
  }
}

async function check(id, since, author) {
  const wrong = [];
  const folder = join(all, id);
  const paths = filesOf(id);
  const { manifest, problems } = readManifest(read(join(folder, "plugin.json")), id);
  wrong.push(...problems);
  const size = paths.reduce((sum, path) => sum + statSync(join(folder, path)).size, 0);
  if (size > LARGEST) wrong.push(`Its source has ${size} bytes: ${LARGEST} at most`);
  if (paths.some((path) => path.endsWith(".wasm"))) wrong.push("It has a .wasm: that is built here, from its source");
  for (const name of ["README.md", "OWNERS", "CHANGELOG.md"]) if (!paths.includes(name)) wrong.push(`There is no ${name}`);
  if (paths.includes("core/Cargo.toml") && !paths.includes("core/Cargo.lock")) wrong.push("There is no core/Cargo.lock");
  if (!manifest) return wrong;
  const official = read(join(root, "app/client/plugins/list.ts"));
  const settings = read(join(root, "app/client/settings/schema.ts"));
  if (official.includes(`id: "${id}"`) || settings.includes(`\n  "${id}.`)) wrong.push(`“${id}” is a name of Brisa: give it another id`);
  if (since) {
    const changed = run("git", ["diff", "--name-only", since, "--", `plugins/${id}`]).trim();
    let before;
    try {
      before = JSON.parse(run("git", ["show", `${since}:plugins/${id}/plugin.json`], { stdio: "pipe" })).version;
    } catch {
      // It is new.
    }
    const owners = ownersOf(id, since);
    if (changed && author && owners.length && !owners.includes(author.toLowerCase())) {
      console.log(`::warning file=plugins/${id}/OWNERS::${author} is no owner of ${id}: it needs the yes of ${owners.join(" or ")}`);
    }
    if (changed && before === manifest.version) wrong.push(`It changed, but its version is still ${before}`);
  }
  if (manifest.main) {
    const code = Object.fromEntries(paths.filter((path) => /\.(tsx?|m?jsx?|css|json|svg|md)$/.test(path)).map((path) => [path, read(join(folder, path))]));
    try {
      // Only checks have the packages that it needs.
      const { bundle } = await import("./client/plugins/host/compile.ts");
      bundle(code, manifest.main, (name) => given.includes(`"${name}"`) || name === "react");
    } catch (error) {
      wrong.push(error.message);
    }
  }
  if (manifest.core) {
    try {
      core(id);
    } catch (error) {
      wrong.push(`Its Rust half does not build: ${error.message}`);
    }
  }
  return wrong;
}

/** Types of all of them at once. */
function types() {
  mkdirSync(work, { recursive: true });
  const config = join(work, "tsconfig.json");
  writeFileSync(config, JSON.stringify({
    compilerOptions: {
      strict: true, noEmit: true, jsx: "react-jsx", module: "esnext", moduleResolution: "bundler", target: "esnext", lib: ["esnext", "dom", "dom.iterable"],
      allowImportingTsExtensions: true, resolveJsonModule: true, skipLibCheck: true, types: [],
      paths: { "@brisa/api": ["../../app/client/plugins/api/brisa.d.ts"] },
    },
    include: ["../*/**/*.ts", "../*/**/*.tsx", "files.d.ts"],
    exclude: ["../*/node_modules", "../brisa"],
  }));
  writeFileSync(join(work, "files.d.ts"), ["css", "svg", "md"].map((end) => `declare module "*.${end}" { const text: string; export default text; }`).join("\n"));
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", config], { stdio: "inherit" });
}

const manifestOf = (id) => JSON.parse(read(join(all, id, "plugin.json")));
const builtBefore = (had) => JSON.parse(read(had ?? "") ?? "{}").plugins ?? [];
/** What was sent out once stays as it is: a change needs a new version. */
const sentOut = (before, id) => before.find((it) => it.manifest.id === id && it.manifest.version === manifestOf(id).version);

/** Runs nothing of a plugin when `cores` has the Rust halves. Of those, only the program is taken: the rest is as in the repository. */
function build(to, had, cores) {
  mkdirSync(to, { recursive: true });
  const before = builtBefore(had);
  const plugins = ids().map((id) => {
    const manifest = manifestOf(id);
    const old = sentOut(before, id);
    if (old) return old;
    const folder = join(work, "pack", id);
    rmSync(folder, { recursive: true, force: true });
    for (const path of filesOf(id)) cpSync(join(all, id, path), join(folder, path), { recursive: true });
    if (manifest.core) cpSync(cores ? join(cores, id, "core.wasm") : core(id), join(folder, "core.wasm"));
    const file = `${id}-${manifest.version}.zip`;
    rmSync(join(to, file), { force: true });
    run("zip", ["-q", "-X", "-r", join(to, file), "."], { cwd: folder });
    const data = readFileSync(join(to, file));
    const changes = /^## .*\n+((?:(?!^## ).*\n?)*)/m.exec(read(join(all, id, "CHANGELOG.md")) ?? "")?.[1].trim();
    console.log(`${file}: ${data.length} bytes`);
    return { manifest, file, size: data.length, sha256: createHash("sha256").update(data).digest("hex"), by: read(join(all, id, "OWNERS")).trim().split(/\s+/)[0], changes };
  });
  writeFileSync(join(to, "index.json"), JSON.stringify({ plugins, harmful: JSON.parse(read(join(all, "harmful.json"))) }, null, 1));
}

if (task === "check") {
  const since = option("--since"), author = option("--author");
  let bad = false;
  for (const id of rest.length ? rest : ids()) {
    const wrong = await check(id, since, author);
    console.log(wrong.length ? `${id}\n${wrong.map((it) => `  - ${it}`).join("\n")}` : `${id}: good`);
    bad ||= wrong.length > 0;
  }
  types();
  if (bad) process.exit(1);
} else if (task === "cores") {
  const before = builtBefore(option("--had"));
  console.log(JSON.stringify(ids().filter((id) => manifestOf(id).core && !sentOut(before, id))));
} else if (task === "core" && rest.length === 2) {
  const [to, id] = rest;
  if (!ids().includes(id)) throw new Error(`There is no plugin ${id}`);
  mkdirSync(resolve(to), { recursive: true });
  cpSync(core(id), join(resolve(to), "core.wasm"));
} else if (task === "build" && rest.length) {
  const had = option("--had"), cores = option("--cores");
  build(resolve(rest[0]), had, cores && resolve(cores));
} else {
  console.error("node app/plugins.mjs check [--since <commit>] [--author <name>] [id…]\nnode app/plugins.mjs cores [--had <index.json>]\nnode app/plugins.mjs core <folder> <id>\nnode app/plugins.mjs build <folder> [--had <index.json>] [--cores <folder>]");
  process.exit(1);
}
