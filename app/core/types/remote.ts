/** Real files for `jsr:`, `npm:` and `https:` modules, found with `deno info`. */
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export type Found = { file: string } | { npm: string; sub: string };

export class Remote {
  private redirects = new Map<string, string>();
  private mirrored = new Map<string, string>();
  private typesOf = new Map<string, string>();
  private asked = new Set<string>();
  /** JSR package name -> the version in use. */
  private jsr = new Map<string, string>();
  private modulesCache: string | undefined;
  /** npm package name -> folder in the Deno cache. */
  readonly npm = new Map<string, string>();

  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, ".gitignore"), "*\n");
  }

  private run(args: string[]) {
    const out = new Deno.Command(Deno.execPath(), { args, env: { NO_COLOR: "1" }, stderr: "null" }).outputSync();
    return out.success ? new TextDecoder().decode(out.stdout) : "";
  }

  /** Deno's global declarations. */
  denoTypes(): string {
    const file = join(this.dir, "deno.d.ts");
    writeFileSync(file, this.run(["types"]));
    return file;
  }

  find(spec: string): Found | undefined {
    if (!this.asked.has(spec) && !this.redirects.has(spec) && !this.mirrored.has(spec)) this.load(spec);
    return this.lookup(spec);
  }

  /** The subpaths (`.`, `./parse-args`) that a `jsr:` package exposes, from the list Deno keeps of its version. */
  jsrExports(spec: string): string[] {
    const name = /^jsr:\/?(@[^/]+\/[^@/]+)/.exec(spec)?.[1];
    if (!name) return [];
    this.find(spec);
    const version = this.jsr.get(name);
    if (!version) return [];
    try {
      this.modulesCache ??= JSON.parse(this.run(["info", "--json"])).modulesCache as string;
      // Deno names a cached file by the hash of its URL's path.
      const file = createHash("sha256").update(`/${name}/${version}_meta.json`).digest("hex");
      // Below the file's own text it keeps a comment with the response headers.
      const text = readFileSync(join(this.modulesCache, "https/jsr.io", file), "utf8").split("\n// denoCacheMetadata=")[0];
      return Object.keys(JSON.parse(text).exports ?? {});
    } catch {
      return [];
    }
  }

  /** Asks again for what was not found, as after an install or a connection that failed. */
  retry() {
    for (const spec of this.asked) if (!this.lookup(spec)) this.asked.delete(spec);
  }

  private lookup(spec: string, depth = 0): Found | undefined {
    if (depth > 10) return;
    const next = this.redirects.get(spec) ?? this.typesOf.get(spec);
    if (next) return this.lookup(next, depth + 1);
    const file = this.mirrored.get(spec);
    if (file) return { file };
    const npm = /^npm:\/?((?:@[^/]+\/)?[^@/]+)(?:@[^/]*)?(?:\/(.*))?$/.exec(spec);
    const dir = npm && this.npm.get(npm[1]);
    if (dir) return { npm: dir, sub: npm[2] ?? "" };
  }

  private load(spec: string) {
    this.asked.add(spec);
    const temp = Deno.makeTempDirSync();
    try {
      const entry = join(temp, "entry.ts");
      writeFileSync(entry, `import ${JSON.stringify(spec)};\n`);
      const text = this.run(["info", "--json", "--no-config", "--no-lock", entry]);
      if (text) this.ingest(JSON.parse(text));
    } finally {
      Deno.removeSync(temp, { recursive: true });
    }
  }

  private ingest(info: any) {
    for (const [from, to] of Object.entries(info.redirects ?? {})) this.redirects.set(from, to as string);
    for (const used of Object.values<string>(info.packages ?? {})) {
      const at = used.lastIndexOf("@");
      // A package that another one brings in another version does not replace the one asked for first.
      if (at > 0 && !this.jsr.has(used.slice(0, at))) this.jsr.set(used.slice(0, at), used.slice(at + 1));
    }
    for (const pkg of Object.values<any>(info.npmPackages ?? {})) {
      if (pkg.localPath) this.npm.set(pkg.name, pkg.localPath);
    }
    for (const mod of info.modules ?? []) {
      if (!/^https?:/.test(mod.specifier) || !mod.local) continue;
      this.mirrored.set(mod.specifier, this.mirror(mod.specifier, mod.local, mod.mediaType));
      const types = mod.typesDependency?.dependency?.specifier;
      if (types) this.typesOf.set(mod.specifier, types);
    }
  }

  /** The Deno cache uses hashed names; copy under the URL layout so relative imports work. */
  private mirror(url: string, local: string, mediaType: string): string {
    const { host, pathname } = new URL(url);
    let path = (host + pathname).replace(/[^\w.@/+-]/g, "_");
    const ext: Record<string, string> = { TypeScript: ".ts", Dts: ".d.ts", TSX: ".tsx", JavaScript: ".js", Mjs: ".mjs" };
    if (!/\.[mc]?[jt]sx?$/.test(path)) path += ext[mediaType] ?? "";
    const file = join(this.dir, "remote", path);
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(local, file);
    return file;
  }
}
