/** One PHP file, parsed, with what is looked up in it again and again. */
import type { SyntaxNode, Tree } from "@lezer/common";
import { parser } from "@lezer/php";
import { readTags, type Tag } from "./phpdoc";
import type { Place } from "./types";

/** A change of a variable inside a function or at the top of a file. */
export type Write = {
  from: number;
  /** Its own right side ends here: up to there it has not happened yet. */
  to: number;
  /** The keys written to, from the outside in: `null` is `[]`. Empty for the variable itself. */
  steps: (SyntaxNode | null)[];
  /**
   * What it gets, and how. `comment` is a `@var` about the variable. With `call` it is an argument, which the
   * function may change if it takes it by reference; with `loop`, the list of `foreach ($list as &$name)`.
   */
  value: { how: "value" | "element" | "key" | "class"; node: SyntaxNode } | { how: "type"; tag: Tag } |
    { how: "call"; node: SyntaxNode; argument: SyntaxNode; at: number | string } | { how: "loop"; node: SyntaxNode; name: string };
  /** For destructuring: what is taken out of the value. */
  take?: (SyntaxNode | number)[];
  /** The block it is in. Once that block reaches a use, nothing before counts. */
  block?: SyntaxNode;
  tag?: Tag;
};

const FUNCTIONS = new Set(["FunctionDefinition", "MethodDeclaration", "FunctionExpression", "ArrowFunction"]);
export const CLASSES = new Set(["ClassDeclaration", "InterfaceDeclaration", "TraitDeclaration", "EnumDeclaration"]);
const BLOCKS = new Set(["Block", "ColonBlock", "Template", "MatchArm", "CaseStatement", "DefaultStatement"]);
const PUNCTUATION = /^[^\w⚠]+$/;

/** The children that mean something: no brackets, commas or comments. */
export function parts(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let at = node.firstChild; at; at = at.nextSibling) {
    if (!PUNCTUATION.test(at.name) && !/Comment$/.test(at.name) && !at.type.isError) out.push(at);
  }
  return out;
}
export const last = (node: SyntaxNode) => parts(node).at(-1);
export const child = (node: SyntaxNode, ...names: string[]) => parts(node).find((it) => names.includes(it.name));
export const up = (node: SyntaxNode, test: (node: SyntaxNode) => boolean) => {
  for (let at = node.parent; at; at = at.parent) if (test(at)) return at;
};

/** The entries of `[…]`, `array(…)` and `list(…)`. Skipped ones, as in `[, $b]`, are `null`. */
export function entries(node: SyntaxNode): (SyntaxNode | null)[] {
  const inside = node.getChild("ValueList") ?? node;
  const out: (SyntaxNode | null)[] = [];
  let found: SyntaxNode | null = null;
  for (let at = inside.firstChild; at; at = at.nextSibling) {
    if (at.name === ",") {
      out.push(found);
      found = null;
    } else if (!PUNCTUATION.test(at.name) && !/Comment$/.test(at.name) && at.name !== "array" && at.name !== "list" && !at.type.isError) found = at;
  }
  if (found) out.push(found);
  return out;
}

export class Unit {
  private parsed?: Tree;
  private readonly writesOf = new Map<number, Map<string, Write[]>>();
  private readonly tagsOf = new Map<number, Tag[]>();
  private found?: Map<string, SyntaxNode[]>;

  constructor(
    readonly path: string,
    readonly text: string,
    /** Added to an offset here to get the one in the file. Not 0 for code inside a comment. */
    readonly shift = 0,
    /** Where that comment is, for its class and imports. */
    readonly outer?: { unit: Unit; node: SyntaxNode },
  ) {}

  /** Many candidates have the right name but are never reached before the search ends. */
  get tree(): Tree {
    return this.parsed ??= parser.parse(this.text);
  }

  of = (node: { from: number; to: number }) => this.text.slice(node.from, node.to);
  place = (node: { from: number; to: number }): Place => ({ path: this.path, from: node.from + this.shift, to: node.to + this.shift });

  /** The function around a node, or the file. */
  scope = (node: SyntaxNode) => up(node, (it) => FUNCTIONS.has(it.name)) ?? this.tree.topNode;

  private get names(): { uses: Map<string, string>; namespace: string } {
    if (this.outer) return this.outer.unit.names;
    const uses = new Map<string, string>();
    let namespace = "";
    const declarations = (parent: SyntaxNode) => {
      for (const node of parts(parent)) {
        if (node.name === "NamespaceDefinition") {
          const name = child(node, "QualifiedName", "Name");
          if (name) namespace = this.of(name);
          const block = node.getChild("Block");
          if (block) declarations(block);
        } else if (node.name === "NamespaceUseDeclaration") {
          const [, kind, body] = /^use\s+(function\s+|const\s+)?([^;]*)/i.exec(this.of(node)) ?? [];
          const group = /^([\w\\\s]*)\{([^}]*)\}/.exec(body ?? "");
          for (const one of (group?.[2] ?? body ?? "").split(",")) {
            const it = /^\s*\\?([\w\\]+)(?:\s+as\s+(\w+))?\s*$/i.exec(one);
            if (!it) continue;
            const full = (group?.[1] ?? "").trim().replace(/^\\/, "") + it[1];
            uses.set(`${kind ? kind.trim().toLowerCase() : "class"} ${(it[2] ?? it[1].split("\\").pop()!).toLowerCase()}`, full);
          }
        }
      }
    };
    declarations(this.tree.topNode);
    const value = { uses, namespace };
    Object.defineProperty(this, "names", { value });
    return value;
  }

  get namespace() {
    return this.names.namespace;
  }

  /** The full name of a class written as `name`. */
  className = (name: string) => {
    if (name.startsWith("\\")) return name.slice(1);
    const [head, ...rest] = name.split("\\");
    const used = this.names.uses.get(`class ${head.toLowerCase()}`);
    if (used) return [used, ...rest].join("\\");
    return this.namespace ? `${this.namespace}\\${name}` : name;
  };

  /** The names a function call may mean, best first: PHP falls back to the global one. */
  functionNames = (name: string) => {
    if (name.startsWith("\\")) return [name.slice(1)];
    const used = this.names.uses.get(`function ${name.toLowerCase()}`);
    if (used) return [used];
    if (name.includes("\\")) return [this.className(name)];
    return this.namespace ? [`${this.namespace}\\${name}`, name] : [name];
  };

  /** Every node of some kinds, in order. Kept, as each file is asked about the same few. */
  all(name: string): SyntaxNode[] {
    if (!this.found) {
      this.found = new Map();
      this.tree.iterate({
        enter: (at) => {
          if (!CLASSES.has(at.name) && !/^(?:ConstDeclaration|FunctionDefinition|ReturnStatement|(?:Yield|Call|New|Assignment|Update|Subscript)Expression)$/.test(at.name)) return;
          const list = this.found!.get(at.name) ?? [];
          if (!list.length) this.found!.set(at.name, list);
          list.push(at.node);
        },
      });
    }
    return this.found.get(name) ?? [];
  }

  private commentBefore(node: SyntaxNode) {
    for (let at = node.prevSibling; at && /Comment$|^Attributes$/.test(at.name); at = at.prevSibling) {
      if (at.name === "BlockComment") return at;
    }
  }

  private read(comment: SyntaxNode) {
    let tags = this.tagsOf.get(comment.from);
    if (!tags) this.tagsOf.set(comment.from, tags = readTags(this.of(comment), comment.from + this.shift, this.path, this.className));
    return tags;
  }

  /** The PHPDoc right before a declaration. */
  tags(node: SyntaxNode): Tag[] {
    const comment = this.commentBefore(node);
    return comment ? this.read(comment) : [];
  }

  /** What happens to each variable in a function or file, in order. Nested functions have their own. */
  writes(scope: SyntaxNode): Map<string, Write[]> {
    const known = this.writesOf.get(scope.from);
    if (known) return known;
    const out = new Map<string, Write[]>();
    this.writesOf.set(scope.from, out);
    const add = (name: string, write: Write) => {
      const writes = out.get(name);
      if (writes) writes.push(write);
      else out.set(name, [write]);
    };

    /** `$a`, `$a['x'][]`, or what `[$a, 'k' => $b]` takes out. */
    const put = (target: SyntaxNode, rest: Omit<Write, "steps">) => {
      const steps: Write["steps"] = [];
      let at: SyntaxNode | undefined = target;
      while (at?.name === "SubscriptExpression") {
        const [base, index]: SyntaxNode[] = parts(at);
        steps.unshift(index ?? null);
        at = base;
      }
      if (at?.name === "VariableName") add(this.of(at), { ...rest, steps });
      else if ((at?.name === "ArrayExpression" || at?.name === "ListExpression") && !steps.length) {
        entries(at).forEach((entry, index) => {
          if (!entry) return;
          const [key, value] = entry.name === "Pair" ? parts(entry) : [undefined, entry];
          if (value) put(value, { ...rest, take: [...(rest.take ?? []), key ?? index] });
        });
      }
    };

    /** Only a variable, or a part of one, can be given by reference. */
    const rooted = (node: SyntaxNode | undefined) => {
      let at = node;
      while (at?.name === "SubscriptExpression") at = parts(at)[0];
      return at?.name === "VariableName" && this.of(at) !== "$this";
    };

    const walk = (node: SyntaxNode, block: SyntaxNode, sure: boolean) => {
      for (let at = node.firstChild; at; at = at.nextSibling) {
        if (FUNCTIONS.has(at.name) || CLASSES.has(at.name)) continue;
        const where = { from: at.from, to: at.to, block: sure ? block : undefined };
        if (at.name === "AssignmentExpression" || (at.name === "UpdateExpression" && at.getChild("UpdateOp"))) {
          const [target, op, value] = parts2(at);
          if (target && value && (at.name === "AssignmentExpression" || this.of(op) === "??=")) {
            const statement = at.parent?.name === "ExpressionStatement" ? at.parent : undefined;
            const tag = statement && this.tags(statement).find((it) => it.name === "var" && (!it.variable || it.variable === this.of(target)));
            put(target, { ...where, ...(op.name === "UpdateOp" ? { block: undefined } : {}), value: { how: "value", node: value }, tag });
          }
        } else if (at.name === "ForeachStatement") {
          const [list, , target] = parts(at.getChild("ForSpec") ?? at);
          const pair = target?.name === "Pair" ? parts(target) : undefined;
          const spec = { from: at.from, to: at.getChild("ForSpec")?.to ?? at.from, block: at.getChild("Block") ?? at.getChild("ColonBlock") ?? undefined };
          if (pair?.[1]) put(pair[0], { ...spec, value: { how: "key", node: list } });
          const value = pair ? pair[1] : target;
          if (value) put(value, { ...spec, value: { how: "element", node: list } });
          // The grammar has no place for this `&`.
          if (value?.name === "VariableName" && /&\s*$/.test(this.text.slice(list.to, value.from)) && rooted(list)) {
            const inside = { from: at.from, to: at.to, block: undefined };
            put(list, { ...inside, value: { how: "loop", node: at, name: this.of(value) } });
          }
        } else if (at.name === "CallExpression" || at.name === "NewExpression") {
          parts(at.getChild("ArgList") ?? at).forEach((argument, index) => {
            if (argument.parent?.name !== "ArgList") return;
            const named = argument.name === "NamedArgument" ? argument.getChild("Name") : null;
            const given = named ? last(argument) : argument;
            if (given && rooted(given)) put(given, { ...where, block: undefined, value: { how: "call", node: at!, argument: given, at: named ? this.of(named) : index } });
          });
        } else if (at.name === "FunctionStaticDeclaration") {
          for (const one of at.getChildren("VariableDeclarator")) {
            const [name, , value] = parts2(one);
            if (name && value) put(name, { ...where, value: { how: "value", node: value } });
          }
        } else if (at.name === "CatchDeclarator") {
          const name = at.getChild("VariableName");
          if (name) put(name, { ...where, block: undefined, value: { how: "class", node: at } });
        } else if (at.name === "BlockComment") {
          for (const tag of this.read(at)) if (tag.name === "var" && tag.variable) add(tag.variable, { ...where, block: undefined, steps: [], value: { how: "type", tag } });
        }
        // An assignment inside a condition or a `&&` may not happen.
        const still = sure && !/^(ConditionalExpression|MatchExpression|BinaryExpression)$/.test(at.name);
        if (BLOCKS.has(at.name)) walk(at, at, true);
        else walk(at, block, still);
      }
    };
    walk(scope, scope, true);
    return out;
  }
}

/** `[target, operator, value]` of an assignment. */
export function parts2(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let at = node.firstChild; at; at = at.nextSibling) {
    if (/^(AssignOp|UpdateOp)$/.test(at.name) || (!PUNCTUATION.test(at.name) && !/Comment$/.test(at.name) && !at.type.isError)) out.push(at);
  }
  return out;
}

/** The text of a string literal without its quotes; nothing when it has variables or escapes of `"…"`. */
export function literal(unit: Unit, node: SyntaxNode | null | undefined): string | undefined {
  if (!node) return;
  const raw = unit.of(node);
  if (node.name === "Integer") return /^\d+$/.test(raw) ? String(Number(raw)) : undefined;
  if (node.name !== "String" || node.firstChild) return;
  const body = /^[bB]?(['"])([\s\S]*)\1$/.exec(raw);
  if (!body || (body[1] === '"' && /[\\$]/.test(body[2]))) return;
  return body[2].replace(/\\(['\\])/g, "$1");
}
