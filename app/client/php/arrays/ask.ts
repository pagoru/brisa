/** The questions the editor asks: what to suggest at a place, and where a key is set. */
import type { SyntaxNode } from "@lezer/common";
import { Engine, type Context, type Project } from "./engine";
import { all, describe, elements, isIndex, type Place, type Type } from "./types";
import { literal, parts, Unit, up } from "./unit";

export type Suggestion = { label: string; kind: "key" | "text" | "method" | "property"; returns: string };
/** What replaces `from` to `to`. With `quote`, the place has no quotes yet. */
export type Suggestions = { from: number; to: number; quote: boolean; options: Suggestion[] };

/** Typed instead of the name that is missing, so the code around parses. */
const FILLER = "zz";

/** The array whose key a string is, including functions that take a key. */
function arrayOf(node: SyntaxNode, unit: Unit): SyntaxNode | undefined {
  const { parent } = node;
  if (parent?.name === "SubscriptExpression") {
    const [base, index] = parts(parent);
    return index?.from === node.from ? base : undefined;
  }
  if (parent?.name === "ArgList") {
    const name = unit.of(parent.parent?.firstChild ?? parent).replace(/^\\/, "").toLowerCase();
    const [first, second, third] = parts(parent);
    if (name === "array_column" && (second?.from === node.from || third?.from === node.from)) return first;
    if ((name === "array_key_exists" || name === "key_exists") && first?.from === node.from) return second;
  }
}

function arrayType(engine: Engine, array: SyntaxNode, node: SyntaxNode, context: Context) {
  const type = engine.type(array, context);
  return node.parent?.name === "ArgList" && array.from < node.from ? all(elements(type)) : type;
}

/** What a string is compared with or given to. */
function partner(node: SyntaxNode): SyntaxNode | undefined {
  const { parent } = node;
  if (parent?.name === "BinaryExpression" && parent.getChild("CompareOp")) return parts(parent).find((it) => it.from !== node.from && it.name !== "CompareOp");
  if (parent?.name === "AssignmentExpression") return parts(parent)[0]?.from === node.from ? undefined : parts(parent)[0];
  const switched = parent?.name === "CaseStatement" ? up(parent, (it) => it.name === "SwitchStatement") : parent?.name === "MatchArm" ? up(parent, (it) => it.name === "MatchExpression") : undefined;
  // In `match`, the value after `=>` is not compared.
  if (switched && !(parent!.name === "MatchArm" && parent!.lastChild?.from === node.from)) return parts(switched.getChild("ParenthesizedExpression") ?? switched)[0];
}

/** Strings the same expression is compared with elsewhere in the function. */
function compared(target: SyntaxNode, unit: Unit, except: SyntaxNode): string[] {
  const scope = unit.scope(target);
  const wanted = unit.of(target).replace(/\s+/g, "");
  const out: string[] = [];
  scope.cursor().iterate((at) => {
    if (at.name !== "String" || at.from === except.from) return;
    const node = at.node;
    if (unit.scope(node).from !== scope.from) return;
    const other = partner(node);
    const value = other && unit.of(other).replace(/\s+/g, "") === wanted ? literal(unit, node) : undefined;
    if (value) out.push(value);
  });
  return out;
}

function keysOf(type: Type): Suggestion[] {
  return [...type.keys].filter(([name]) => !isIndex(name)).map(([label, key]) => ({ label, kind: "key", returns: describe(all(key.values)) }));
}

/** The methods and properties of an object, the way `->` sees them from the code at `node`. */
function members(engine: Engine, owner: string, unit: Unit, node: SyntaxNode): Suggestion[] {
  const around = engine.classAround(unit, node);
  const family = engine.lineage(owner);
  const inside = around && (family.some((it) => it.name === around.name) || engine.lineage(around.name).some((it) => it.name === owner));
  const out: Suggestion[] = [];
  for (const found of family) {
    const of = found.unit.of;
    for (const member of Engine.members(found)) {
      const words = parts(member).map((it) => it.name === "Visibility" ? of(it) : it.name);
      const visible = !words.includes("private") ? !words.includes("protected") || inside : around?.name === found.name;
      if (words.includes("static") || (!visible && member.name !== "MethodDeclaration")) continue;
      const returns = engine.returnText(member, found.unit);
      if (member.name === "PropertyDeclaration") {
        for (const one of member.getChildren("VariableDeclarator")) out.push({ label: of(one.firstChild!).slice(1), kind: "property", returns });
      } else if (member.name === "MethodDeclaration") {
        const label = of(member.getChild("Name") ?? member);
        if (visible && !label.startsWith("__")) out.push({ label, kind: "method", returns });
        for (const one of label === "__construct" ? member.getChild("ParamList")?.getChildren("PropertyParameter") ?? [] : []) {
          const access = of(one.getChild("Visibility") ?? one);
          const seen = access === "private" ? around?.name === found.name : access !== "protected" || inside;
          if (seen) out.push({ label: of(one.getChild("VariableName")!).slice(1), kind: "property", returns: engine.returnText(one, found.unit) });
        }
      }
    }
    for (const tag of found.unit.tags(found.node)) if (tag.name === "property" && tag.variable) out.push({ label: tag.variable.slice(1), kind: "property", returns: describe(tag.type) });
  }
  return out;
}

const unique = (options: Suggestion[]) => [...new Map([...options].reverse().map((it) => [it.label, it])).values()].reverse();

/** Reuse the open file's syntax tree for every round of a question and for the next one. */
function current(project: Project, path: string, text: string): Unit {
  const file = project.unit(path);
  return file?.text === text ? file : new Unit(path, text);
}

export function suggest(project: Project, path: string, text: string, offset: number): Suggestions | null {
  const before = text.slice(0, offset);
  // `$a['user']->` and `$a[` have nothing after them yet, and the parser would take the next line for it.
  const arrow = /->\s*(\w*)$/.exec(before);
  const open = /[\w)\]]\[$/.test(before) && !/^\s*['"$\w\\-]/.test(text.slice(offset));
  const source = arrow && !arrow[1]
    ? `${before}${FILLER}${/^[^\S\n]*(\n|$|\})/.test(text.slice(offset)) ? ";" : ""}${text.slice(offset)}`
    : open ? `${before}''${/^\s*\]/.test(text.slice(offset)) ? "" : "];"}${text.slice(offset)}` : text;
  const unit = current(project, path, source);
  const context: Context = { unit };
  const engine = new Engine(project);
  const node = unit.tree.resolveInner(open ? offset + 1 : offset, arrow && !arrow[1] ? 1 : -1);

  if (arrow) {
    const at = node.name === "Name" ? node.parent : node;
    const base = at?.name === "MemberExpression" ? parts(at)[0] : undefined;
    if (!base) return null;
    const options = unique([...engine.type(base, context).classes].flatMap((name) => members(engine, name, unit, node)));
    return options.length ? { from: offset - arrow[1].length, to: offset, quote: false, options } : null;
  }
  if (node.name !== "String" || node.getChild("Interpolation")) return null;
  // Only between the quotes.
  const closed = /^(['"])[\s\S]*\1$/.test(unit.of(node)) && node.to - node.from > 1;
  if (!open && (offset <= node.from || (closed && offset >= node.to))) return null;
  const range = open ? { from: offset, to: offset, quote: true } : { from: node.from + 1, to: closed ? node.to - 1 : offset, quote: false };
  const array = arrayOf(node, unit);
  if (array) {
    const options = keysOf(arrayType(engine, array, node, context));
    return options.length ? { ...range, options } : null;
  }
  const other = partner(node);
  if (!other) return null;
  const texts = new Set([...engine.type(other, context).texts, ...compared(other, unit, node)]);
  return texts.size ? { ...range, options: [...texts].map((label) => ({ label, kind: "text", returns: "" })) } : null;
}

/** The key at a place in the code, if there is one. */
function keyAt(unit: Unit, offset: number) {
  const inner = unit.tree.resolveInner(offset, 1);
  const node = inner.name === "String" ? inner : unit.tree.resolveInner(offset, -1);
  const name = literal(unit, node);
  if (name === undefined || node.name !== "String") return;
  const array = arrayOf(node, unit);
  return array && { node, name, array };
}

/** Where the key at a place is set, without the place itself. */
export function definitions(project: Project, path: string, text: string, offset: number): Place[] {
  const unit = current(project, path, text);
  const key = keyAt(unit, offset);
  if (!key) return [];
  const found = arrayType(new Engine(project), key.array, key.node, { unit }).keys.get(key.name)?.at ?? [];
  const seen = new Set<string>();
  return found.filter((it) => {
    const id = `${it.path}:${it.from}`;
    return !seen.has(id) && seen.add(id) && !(it.path === path && it.from === key.node.from + 1);
  });
}
