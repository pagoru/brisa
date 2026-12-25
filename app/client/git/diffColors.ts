/**
 * The colors of a diff that is not an editor: the unified view, commits and the history of a file. The whole file is
 * read by the grammar, as a hunk can start inside a comment, and PHP is only PHP after its `<?php`.
 */
import type { Tree } from "@lezer/common";
import { highlightTree } from "@lezer/highlight";
import { hostOf } from "../editor/hostStrings";
import { htmlMarks } from "../editor/htmlStrings";
import { jsTheme } from "../editor/jsColors";
import { jsTokens } from "../editor/jsTokens";
import { phpNames } from "../editor/phpNames";
import { sqlTheme } from "../editor/sql";
import { sqlMarks } from "../editor/sqlStrings";
import { typeTheme, type TypeColor } from "../editor/typeColors";
import { isTypeScript } from "../editor/typescript";
import { yamlTheme } from "../editor/yamlColors";
import { yamlTokens } from "../editor/yamlTokens";
import { highlighterFor, parserFor } from "../find/highlightLine";
import { isPhp } from "../php/files";
import { setting } from "../settings/store";
import type { Hunk } from "./api";
import { paint, sparse, type Lines, type Mark } from "./diffLines";
import { originalText } from "./original";

export type Sides = { old: Lines; now: Lines };

/** A longer file is colored from its hunks alone, so that a click on it stays quick. */
const LONG = 1_000_000;

let styled = false;
/** The editor keeps these rules to itself, so the diff gets its own copy. */
function addStyles() {
  if (styled) return;
  styled = true;
  const css = [jsTheme, yamlTheme, sqlTheme, typeTheme].flatMap((theme) =>
    Object.entries(theme).map(([selectors, rules]) => {
      const where = selectors.split(",").map((it) => `.diff-body ${it.trim().replace(/^\.cm-content /, "")}`).join(",");
      const what = Object.entries(rules).map(([name, value]) => `${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${value}`).join(";");
      return `${where}{${what}}`;
    })
  );
  document.head.append(Object.assign(document.createElement("style"), { textContent: css.join("\n") }));
}

/** `types` is what the type service says of the same text. */
async function colorsOf(path: string, text: string, types: TypeColor[] = []): Promise<Lines | undefined> {
  const name = path.split("/").pop()!;
  const parser = await parserFor(name);
  if (!parser) return undefined;
  const slice = (from: number, to: number) => text.slice(from, to);
  const tree: Tree = parser.parse(text);
  const marks: Mark[] = [];
  highlightTree(tree, highlighterFor(name), (from, to, className) => marks.push({ from, to, className }));
  if (isTypeScript(path)) marks.push(...jsTokens(tree, slice).map(({ from, to, kind }) => ({ from, to, className: `cm-js-${kind}` })));
  if (isPhp(path)) marks.push(...phpNames(tree, slice).map(({ from, to, roles }) => ({ from, to, className: roles.map((it) => `cm-role-${it}`).join(" ") })));
  if (/\.ya?ml$/i.test(path)) marks.push(...yamlTokens(tree, slice).map(({ from, to, type }) => ({ from, to, className: `cm-yaml-${type}` })));
  marks.push(...types.map(({ from, to, kind, roles = [] }) => ({ from, to, className: [kind, ...roles].map((it) => `cm-ts-${it}`).join(" ") })));
  const host = hostOf(path);
  if (host && setting("editor.sqlInStrings")) marks.push(...sqlMarks(tree, slice, host).map(({ from, to, kind }) => ({ from, to, className: `cm-sql-${kind}` })));
  if (host && setting("editor.htmlInStrings")) {
    const html = await parserFor("a.html");
    if (html) {
      const found = htmlMarks(tree, slice, host, html, [highlighterFor("a.html")]);
      marks.push(...found.texts.map((it) => ({ ...it, className: "", alone: true })));
      marks.push(...found.tokens.map(({ from, to, classes }) => ({ from, to, className: classes })));
    }
  }
  addStyles();
  return paint(text, marks);
}

/** `text` is the file after the changes, when it can be read. */
export async function diffColors(path: string, hunks: Hunk[], text?: string, types?: (text: string) => Promise<TypeColor[]>): Promise<Sides | undefined> {
  const whole = text !== undefined && text.length < LONG ? text.replace(/\r\n/g, "\n") : undefined;
  const now = whole ?? sparse(hunks, "+");
  const old = whole === undefined ? sparse(hunks, "-") : originalText(whole, hunks);
  const found = whole === undefined ? undefined : await types?.(whole).catch(() => undefined);
  const [a, b] = await Promise.all([colorsOf(path, old), colorsOf(path, now, found)]);
  return a && b && { old: a, now: b };
}
