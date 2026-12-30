/**
 * Duplicated code: runs of tokens that appear twice in the project. Comments, spacing and imports do not
 * count, and a copy may rename what its file declares, as long as it renames it the same way everywhere.
 */
import ts from "typescript";

/** Brisa's own code, past TypeScript's: see `allowed` in the client's `typescript.ts`. */
export const DUPLICATE = 90104;

/** A fragment is worth a warning only past both sizes. */
export const MIN_TOKENS = 50;
export const MIN_LINES = 5;
/** Bigger files are generated or bundled. */
const MAX_CHARS = 400_000;
/** Places a window is compared with: code that repeats more often than this adds nothing. */
const MAX_PLACES = 30;
const BASE = 1000003;

/** A file's tokens, one entry of each array for each: flat, as a big project has millions of them. */
type Tokens = {
  length: number;
  /** What is compared: the token, or the same number for every name that is no member. */
  key: Int32Array;
  text: Int32Array;
  /** Whether the file declares the name, so that a copy may call it something else. */
  renamable: Uint8Array;
  start: Uint32Array;
  line: Uint32Array;
  column: Uint32Array;
};

export type Place = { path: string; line: number; column: number };
export type Duplicate = { from: number; to: number; error: boolean; message: string; code: number; also: Place[] };

/** One number for each different key, shared by every file so that hashes compare. */
const ids = new Map<string, number>();
const idOf = (key: string) => ids.get(key) ?? (ids.set(key, ids.size + 1), ids.size);
const NAME = idOf("$");
const CLOSING = new Set(["}", ")", "]", ";", ","].map(idOf));
const [BRACE, SEMICOLON] = [idOf("}"), idOf(";")];
const HEADS = new Set(["export", "function", "class"].map(idOf));

/** Names that belong to an object or to markup, and so are part of what the code does. */
function isMember(node: ts.Identifier) {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) return parent.name === node;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  return ts.isJsxAttribute(parent) || ts.isJsxOpeningElement(parent) || ts.isJsxClosingElement(parent) || ts.isJsxSelfClosingElement(parent);
}

function tokenize(path: string, text: string): Tokens {
  if (text.length > MAX_CHARS) text = "";
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true);
  const declared = new Set<string>();
  const leaves: ts.Node[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) return;
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node) || ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isTypeParameterDeclaration(node)) &&
      node.name && ts.isIdentifier(node.name)
    ) declared.add(node.name.text);
    const children = node.getChildren(source);
    if (children.length) children.forEach(walk);
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.kind !== ts.SyntaxKind.SyntaxList) leaves.push(node);
  };
  walk(source);
  const tokens: Tokens = {
    length: 0,
    key: new Int32Array(leaves.length),
    text: new Int32Array(leaves.length),
    renamable: new Uint8Array(leaves.length),
    start: new Uint32Array(leaves.length),
    line: new Uint32Array(leaves.length),
    column: new Uint32Array(leaves.length),
  };
  for (const node of leaves) {
    const start = node.getStart(source);
    const written = text.slice(start, node.getEnd()).trim();
    if (!written) continue;
    const free = ts.isIdentifier(node) && !isMember(node);
    const at = source.getLineAndCharacterOfPosition(start);
    const i = tokens.length++;
    tokens.text[i] = idOf(written);
    tokens.key[i] = free ? NAME : tokens.text[i];
    tokens.renamable[i] = free && declared.has(written) ? 1 : 0;
    tokens.start[i] = start;
    tokens.line[i] = at.line;
    tokens.column[i] = at.character;
  }
  return tokens;
}

/** How many tokens from `i` in one file and `j` in the other are the same code. */
function common(a: Tokens, i: number, b: Tokens, j: number, limit: number): number {
  const there = new Map<number, number>(), back = new Map<number, number>();
  let length = 0;
  for (; length < limit; length++) {
    const p = i + length, q = j + length;
    if (p >= a.length || q >= b.length || a.key[p] !== b.key[q]) break;
    const x = a.text[p], y = b.text[q];
    if ((there.get(x) ?? y) !== y || (back.get(y) ?? x) !== x) break;
    // What is not declared in its own file, such as an import or a global, has to be the very same.
    if (x !== y && !(a.renamable[p] && b.renamable[q])) break;
    there.set(x, y);
    back.set(y, x);
  }
  return length;
}

/** Calls `found` with the hash of each window of `MIN_TOKENS` tokens and where it starts. */
function windows(tokens: Tokens, found: (hash: number, at: number) => void) {
  let top = 1;
  for (let i = 1; i < MIN_TOKENS; i++) top = Math.imul(top, BASE);
  let hash = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (i >= MIN_TOKENS) hash = (hash - Math.imul(tokens.key[i - MIN_TOKENS], top)) | 0;
    hash = (Math.imul(hash, BASE) + tokens.key[i]) | 0;
    if (i >= MIN_TOKENS - 1) found(hash, i - MIN_TOKENS + 1);
  }
}

/** A match can run on into the closing brackets before it, or into the head of what comes after it. */
function trim(tokens: Tokens, from: number, to: number): [number, number] {
  while (from < to && CLOSING.has(tokens.text[from])) from++;
  for (let i = to - 1; i > from; i--) {
    if (tokens.text[i] !== BRACE && tokens.text[i] !== SEMICOLON) continue;
    if (tokens.text.subarray(i + 1, to).some((text) => HEADS.has(text))) to = i + 1;
    break;
  }
  return [from, to];
}

export class Duplicates {
  private files = new Map<string, { stamp: string; tokens: Tokens }>();

  private tokens(path: string, stamp: string, read: (path: string) => string | undefined): Tokens {
    let known = this.files.get(path);
    if (!known || known.stamp !== stamp) this.files.set(path, known = { stamp, tokens: tokenize(path, read(path) ?? "") });
    return known.tokens;
  }

  /**
   * The fragments of `path` that are written elsewhere too. `stamps` names every file to search, with a value
   * that changes with its contents; `shown` turns a path into what the message says.
   */
  find(path: string, stamps: Map<string, string>, read: (path: string) => string | undefined, shown: (path: string) => string): Duplicate[] {
    for (const file of this.files.keys()) if (!stamps.has(file)) this.files.delete(file);
    const stamp = stamps.get(path);
    if (stamp === undefined) return [];
    const own = this.tokens(path, stamp, read);
    const text = read(path) ?? "";

    const wanted = new Map<number, { path: string; at: number }[]>();
    windows(own, (hash) => wanted.set(hash, []));
    if (!wanted.size) return [];
    for (const [file, stamp] of stamps) {
      windows(this.tokens(file, stamp, read), (hash, at) => {
        const places = wanted.get(hash);
        if (places && places.length < MAX_PLACES) places.push({ path: file, at });
      });
    }

    const found: Duplicate[] = [];
    let next = 0;
    windows(own, (hash, i) => {
      if (i < next) return;
      const matches: { path: string; at: number; length: number }[] = [];
      for (const place of wanted.get(hash)!) {
        // In the same file a copy cannot overlap the fragment it copies.
        const limit = place.path === path ? Math.abs(place.at - i) : Infinity;
        if (limit < MIN_TOKENS) continue;
        const length = common(own, i, this.files.get(place.path)!.tokens, place.at, limit);
        if (length >= MIN_TOKENS) matches.push({ ...place, length });
      }
      if (!matches.length) return;
      const length = Math.max(...matches.map((m) => m.length));
      const [from, to] = trim(own, i, i + length);
      const lines = to > from ? own.line[to - 1] - own.line[from] + 1 : 0;
      if (to - from < MIN_TOKENS || lines < MIN_LINES) return;
      next = i + length;
      const also = matches.map((m) => {
        const other = this.files.get(m.path)!.tokens, at = m.at + from - i;
        return { path: m.path, line: other.line[at] + 1, column: other.column[at] };
      });
      const where = `${shown(also[0].path)}:${also[0].line}`;
      const more = also.length > 1 ? ` and ${also.length - 1} more` : "";
      const start = own.start[from];
      const end = text.indexOf("\n", start);
      found.push({
        from: start,
        to: end < 0 ? text.length : text.slice(0, end).trimEnd().length,
        error: false,
        message: `Duplicated code (${lines} lines), also in ${where}${more}.`,
        code: DUPLICATE,
        also,
      });
    });
    return found;
  }
}
