/** Imports of styles and assets (`./a.module.scss`, `./logo.svg?url`): typed like Vite's `vite/client` does. */
import ts from "typescript";
import { dirname, resolve } from "node:path";

const STYLES = ["css", "scss", "sass", "less", "styl", "stylus", "pcss", "postcss"];
const FILES = [
  "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "ico", "bmp", "apng",
  "mp4", "webm", "ogg", "mp3", "wav", "flac", "aac", "woff", "woff2", "eot", "ttf", "otf", "webmanifest", "pdf", "txt",
];

/** Where the built-in declarations live, so they can be recognized and never reported. */
export const AMBIENT_NAME = "brisa-assets.d.ts";

const modules = (pattern: string, body: string) => `declare module "*.${pattern}" {\n  ${body}\n}\n`;

/** What `vite/client` declares, for projects that do not have it. */
export const AMBIENT = [
  ...STYLES.map((ext) => modules(`module.${ext}`, "const classes: { readonly [key: string]: string };\n  export default classes;")),
  ...STYLES.map((ext) => modules(ext, "const css: string;\n  export default css;")),
  ...FILES.map((ext) => modules(ext, "const src: string;\n  export default src;")),
  ...["raw", "url", "inline"].map((q) => `declare module "*?${q}" {\n  const value: string;\n  export default value;\n}\n`),
].join("");

const ASSET = new RegExp(`\\.(?:${[...STYLES, ...FILES].join("|")})(?:\\?[\\w&=.-]*)?$`, "i");

/** Is this import specifier a style or an asset, not code? */
export const isAsset = (spec: string) => ASSET.test(spec);

/** The file a relative style or asset import points at, when it exists. */
export function assetFile(spec: string, from: string, exists: (file: string) => boolean = ts.sys.fileExists) {
  if (!isAsset(spec) || !/^\.\.?\//.test(spec)) return;
  const file = resolve(dirname(from), spec.replace(/\?.*$/, ""));
  return exists(file) ? file : undefined;
}

/** Does the project already bring Vite's types, by `types` or by a declaration file it includes? */
export function hasViteTypes(options: ts.CompilerOptions, roots: string[], read: (file: string) => string | undefined) {
  if (options.types?.some((t) => t === "vite/client" || t.startsWith("vite/"))) return true;
  return roots.some((file) => /vite\/client|declare\s+module\s+["']\*\.(?:module\.)?(?:s?css|svg|png)["']/.test(read(file) ?? ""));
}

/** The specifier under the cursor, when it is in the quotes of an import and is a style or an asset. */
export function assetAt(source: string, offset: number) {
  for (const { fileName, pos, end } of ts.preProcessFile(source, true, true).importedFiles) {
    if (offset >= pos && offset <= end && isAsset(fileName)) return fileName;
  }
}
