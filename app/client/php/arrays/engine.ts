/**
 * Works out the keys and types of PHP values from the code: what an array was built from, also in other
 * functions and files. After the ideas of the JetBrains plugin deep-assoc-completion; none of its code is here.
 * Everything is a guess from reading, never from running. Each question has limits, so recursion and huge projects end.
 */
import type { SyntaxNode } from "@lezer/common";
import { builtins, callbackValue, type Callback } from "./builtins";
import type { Tag } from "./phpdoc";
import { addKey, all, elements, isArray, listOf, merge, named, none, ofClass, text, type Lazy, type Type } from "./types";
import { child, CLASSES, entries, last, literal, parts, Unit, up, type Write } from "./unit";

/** What the engine reads a project through. */
export type Project = {
  /** The file, or nothing while it is not loaded: whoever asks loads it and asks again. */
  unit: (path: string) => Unit | undefined;
  /** Files that declare a function, method or class with this name, in lower case. */
  declaring: (name: string) => Iterable<string>;
  /** Files that call or create something with this name. */
  calling: (name: string) => Iterable<string>;
};

export type Limits = { steps: number; depth: number; milliseconds: number; callers: number };
export const LIMITS: Limits = { steps: 20_000, depth: 40, milliseconds: 120, callers: 30 };

/** The call a function is being looked at for, so its parameters are what that call gives. */
type Frame = { fn: SyntaxNode; unit: Unit; args: Map<string | number, Lazy> };
export type Context = { unit: Unit; frame?: Frame };
type Found = { unit: Unit; node: SyntaxNode; name: string };

export class Engine {
  private steps = 0;
  private depth = 0;
  private readonly end: number;
  /** Nodes being worked out, to stop where code refers to itself. */
  private readonly open = new Map<string, number>();
  private readonly classes = new Map<string, Found[]>();
  /** Repeated uses of the same expression share a result only inside the same call. */
  private readonly results = new WeakMap<Frame | Unit, Map<string, Type>>();
  /** A limit cut the search short: the answer may lack something. */
  cut = false;

  constructor(private readonly project: Project, private readonly limits = LIMITS) {
    this.end = performance.now() + limits.milliseconds;
  }

  private expired() {
    if (this.steps <= this.limits.steps && performance.now() < this.end) return false;
    this.cut = true;
    return true;
  }

  /** Runs one step of the search, unless it goes around in circles or a limit is reached. */
  private guarded(key: string, work: Lazy): Type {
    this.steps++;
    if (this.depth >= this.limits.depth || this.expired()) {
      this.cut = true;
      return none();
    }
    const inside = this.open.get(key) ?? 0;
    // Once more, as `wrap(wrap($x))` is not a circle.
    if (inside > 1) return none();
    this.open.set(key, inside + 1);
    this.depth++;
    try {
      return work();
    } finally {
      this.depth--;
      this.open.set(key, inside);
    }
  }

  /** The value of an expression. */
  type(node: SyntaxNode | null | undefined, context: Context): Type {
    if (!node) return none();
    const { unit } = context;
    const key = `${unit.path}:${unit.shift}:${node.from}-${node.to}:${node.name}`;
    const scope = context.frame ?? unit;
    let known = this.results.get(scope);
    if (!known) this.results.set(scope, known = new Map());
    const cached = known.get(key);
    if (cached) return cached;
    const result = this.guarded(key, () => this.expression(node, context));
    if (!this.cut && !this.open.get(key)) known.set(key, result);
    return result;
  }

  private expression(node: SyntaxNode, context: Context): Type {
    const { unit } = context;
    const lazy = (it: SyntaxNode | undefined | null): Lazy => () => this.type(it, context);
    switch (node.name) {
      case "String": {
        const value = literal(unit, node);
        return value === undefined ? named("string") : text(value);
      }
      case "HeredocString": return named("string");
      case "Integer": return named("int");
      case "Float": return named("float");
      case "Boolean": return named("bool");
      case "null": return named("null");
      case "ParenthesizedExpression": return this.type(last(node), context);
      case "ArrayExpression": return this.array(node, context);
      case "VariableName": return this.variable(unit.of(node), node, node.from, context);
      case "AssignmentExpression": return this.type(last(node), context);
      case "CloneExpression": return this.type(last(node), context);
      case "ConditionalExpression": {
        const [test, ...values] = parts(node).filter((it) => it.name !== "LogicOp");
        return merge((values.length > 1 ? values : [test, ...values]).map((it) => this.type(it, context)));
      }
      case "BinaryExpression": return this.binary(node, context);
      case "UnaryExpression": return /^\s*!/.test(unit.of(node)) ? named("bool") : this.type(last(node), context);
      case "UpdateExpression": return /\?\?=/.test(unit.of(node)) ? merge(parts(node).filter((it) => it.name !== "UpdateOp").map((it) => this.type(it, context))) : named("int");
      case "CastExpression": {
        const to = unit.of(node.getChild("NamedType") ?? node).toLowerCase();
        const value = this.type(last(node), context);
        if (/array/.test(to)) return isArray(value) ? value : named("array");
        if (/object/.test(to)) return named("object");
        return named(/int/.test(to) ? "int" : /bool/.test(to) ? "bool" : /float|double/.test(to) ? "float" : "string");
      }
      case "MatchExpression":
        return merge((node.getChild("MatchBlock")?.getChildren("MatchArm") ?? []).map((arm) => this.type(last(arm), context)));
      case "FunctionExpression":
      case "ArrowFunction": return ofClass("Closure");
      case "NewExpression": {
        const name = child(node, "Name", "QualifiedName");
        return name ? this.named(unit.of(name), node, context) : none();
      }
      case "SubscriptExpression": {
        const [base, index] = parts(node);
        return this.inside(this.type(base, context), lazy(index), literal(unit, index));
      }
      case "MemberExpression": {
        const [base, name] = parts(node);
        if (name?.name !== "Name") return none();
        return merge([...this.type(base, context).classes].map((it) => this.property(it, unit.of(name))));
      }
      case "ScopedExpression": return this.scoped(node, context);
      case "CallExpression": return this.call(node, context);
      case "Name":
      case "QualifiedName": return this.constant(unit.of(node), unit);
      case "SpreadArgument":
      case "NamedArgument":
      case "VariadicUnpacking": return this.type(last(node), context);
      default: return none();
    }
  }

  /** `$base[$index]`. With an index that is not known it may be any of the values. */
  private inside(base: Type, index: Lazy, known?: string): Type {
    const names = known === undefined ? [...index().texts] : [known];
    if (!names.length) return all(elements(base));
    const found = names.flatMap((name) => base.keys.get(name)?.values ?? []);
    return all(found.length ? [...found, ...base.items] : base.items);
  }

  private array(node: SyntaxNode, context: Context): Type {
    const out = named("array");
    let index = 0;
    for (const entry of entries(node)) {
      if (!entry) continue;
      if (entry.name === "VariadicUnpacking") {
        const { keys, items } = this.type(last(entry), context);
        for (const [name, key] of keys) addKey(out, name, key.values, key.at);
        out.items.push(...items);
      } else if (entry.name === "Pair") {
        const [key, value] = parts(entry);
        this.set(out, key, () => this.type(value, context), context);
      } else {
        // The places of a long list are nothing to choose from.
        const value = () => this.type(entry, context);
        if (index < 20) addKey(out, String(index++), [value], [context.unit.place(entry)]);
        else out.items.push(value);
      }
    }
    return out;
  }

  /** Puts a value under a key written as an expression. */
  private set(out: Type, key: SyntaxNode | undefined, value: Lazy, context: Context) {
    const { unit } = context;
    const known = literal(unit, key);
    const names = known === undefined ? [...this.type(key, context).texts] : [known];
    const at = key && (key.name === "String" ? { from: key.from + 1, to: key.to - 1 } : key);
    for (const name of names) addKey(out, name, [value], at ? [unit.place(at)] : []);
    if (!names.length) out.items.push(value);
  }

  private binary(node: SyntaxNode, context: Context): Type {
    const [left, op, right] = parts(node).length > 2 ? parts(node) : [parts(node)[0], undefined, parts(node)[1]];
    const between = left && right ? context.unit.text.slice(left.to, right.from).trim() : "";
    const sides = () => merge([this.type(left, context), this.type(right, context)]);
    if (between === "??") return sides();
    if (op?.name === "CompareOp" || op?.name === "LogicOp" || /^(&&|\|\||and|or|xor|instanceof|[=!<>]=*)$/i.test(between)) return named("bool");
    if (between === ".") return named("string");
    if (between !== "+") return named("int");
    const both = sides();
    return isArray(both) ? both : named(both.names.has("float") ? "float" : "int");
  }

  /** The class around a node, also when the node is inside a comment. */
  classAround(unit: Unit, node: SyntaxNode): Found | undefined {
    if (unit.outer) {
      const { unit: outer, node: at } = unit.outer;
      const own = CLASSES.has(at.name) ? at : undefined;
      return own ? this.found(outer, own) : this.classAround(outer, at);
    }
    const around = up(node, (it) => CLASSES.has(it.name));
    return around && this.found(unit, around);
  }

  private found(unit: Unit, node: SyntaxNode): Found | undefined {
    const name = node.getChild("Name");
    if (!name) return;
    const short = unit.of(name);
    return { unit, node, name: unit.namespace ? `${unit.namespace}\\${short}` : short };
  }

  /** A class by the name written in the code. */
  private named(name: string, node: SyntaxNode, { unit }: Context): Type {
    if (/^(self|static|parent)$/i.test(name)) {
      const around = this.classAround(unit, node);
      const base = around?.node.getChild("BaseClause");
      const parent = base && child(base, "Name", "QualifiedName");
      const full = /parent/i.test(name) ? parent && around!.unit.className(around!.unit.of(parent)) : around?.name;
      return full ? ofClass(full) : none();
    }
    return ofClass(unit.className(name));
  }

  /** The declarations of a class: usually one, several in projects with copies of a file. */
  private declarations(name: string): Found[] {
    const key = name.toLowerCase();
    const known = this.classes.get(key);
    if (known) return known;
    const out: Found[] = [];
    this.classes.set(key, out);
    for (const path of this.project.declaring(key.split("\\").pop()!)) {
      if (this.expired()) break;
      const unit = this.project.unit(path);
      for (const kind of unit ? CLASSES : []) {
        for (const node of unit!.all(kind)) {
          const found = this.found(unit!, node);
          if (found?.name.toLowerCase() === key) out.push(found);
        }
      }
    }
    return out;
  }

  private parents({ unit, node }: Found): string[] {
    const named = [node.getChild("BaseClause"), node.getChild("ClassInterfaceClause")];
    const traits = node.getChild("DeclarationList")?.getChildren("UseDeclaration") ?? [];
    // Traits come first: what they bring hides what the parent has.
    return [...traits, ...named].flatMap((it) => (it ? [...it.getChildren("Name"), ...it.getChildren("QualifiedName")] : [])).map((it) => unit.className(unit.of(it)));
  }

  /** A class and all it takes from others, nearest first. */
  lineage(name: string): Found[] {
    const out: Found[] = [];
    const seen = new Set<string>();
    const queue = [name];
    while (queue.length && seen.size < 50) {
      const next = queue.shift()!;
      if (seen.has(next.toLowerCase())) continue;
      seen.add(next.toLowerCase());
      for (const found of this.declarations(next)) {
        out.push(found);
        queue.push(...this.parents(found));
      }
    }
    return out;
  }

  static members = ({ node }: Found) => parts(node.getChild("DeclarationList") ?? node.getChild("EnumBody") ?? node);

  /** The value of a tag: its type, and what its example gives. */
  private tag(tag: Tag, unit: Unit, node: SyntaxNode): Type {
    if (!tag.sample) return this.late(tag.type, unit, node);
    const code = new Unit(unit.path, `<?php ${tag.sample.code}`, tag.sample.from - 6, { unit, node });
    let first: SyntaxNode | null = code.tree.topNode.firstChild;
    while (first && first.name !== "ExpressionStatement") first = first.nextSibling;
    return merge([tag.type, this.type(first?.firstChild, { unit: code })]);
  }

  /** `self`, `static` and `$this` of a comment mean the class it is in. */
  private late(type: Type, unit: Unit, node: SyntaxNode): Type {
    if (![...type.classes].some((name) => /(^|\\)(self|static|parent)$/i.test(name))) return type;
    const classes = [...type.classes].flatMap((name) => {
      const word = name.split("\\").pop()!;
      return /^(self|static|parent)$/i.test(word) ? [...this.named(word, node, { unit }).classes] : [name];
    });
    return { ...type, classes: new Set(classes) };
  }

  /** The type declared in the code, as in `?User $user`. */
  private declared(node: SyntaxNode, unit: Unit): Type {
    const type = child(node, "NamedType", "OptionalType", "UnionType", "IntersectionType");
    if (!type) return none();
    const out = none();
    for (const word of unit.of(type).match(/\\?[A-Za-z_][\w\\]*/g) ?? []) {
      const name = word.toLowerCase();
      if (/^(int|float|bool|string|array|null|mixed|void|never|object|callable|iterable|true|false)$/.test(name)) {
        out.names.add(name === "true" || name === "false" ? "bool" : name === "iterable" ? "array" : name);
      } else for (const full of this.named(word, node, { unit }).classes) out.classes.add(full);
    }
    if (type.name === "OptionalType") out.names.add("null");
    return out;
  }

  property(owner: string, name: string): Type {
    return this.guarded(`property ${owner}::${name}`.toLowerCase(), () => {
      const lineage = this.lineage(owner);
      const types: Type[] = [];
      for (const { unit, node } of lineage) {
        for (const tag of unit.tags(node)) if (tag.name === "property" && tag.variable === `$${name}`) types.push(this.tag(tag, unit, node));
        for (const member of Engine.members({ unit, node, name: "" })) {
          if (member.name === "PropertyDeclaration") {
            for (const one of member.getChildren("VariableDeclarator")) {
              const [variable, value] = parts(one).filter((it) => it.name !== "AssignOp");
              if (!variable || unit.of(variable) !== `$${name}`) continue;
              types.push(this.declared(member, unit), this.type(value, { unit }));
              for (const tag of unit.tags(member)) if (tag.name === "var") types.push(this.tag(tag, unit, member));
            }
          } else if (member.name === "MethodDeclaration") {
            const promoted = member.getChild("ParamList")?.getChildren("PropertyParameter") ?? [];
            for (const one of promoted) {
              const variable = one.getChild("VariableName");
              if (variable && unit.of(variable) === `$${name}`) types.push(this.variable(`$${name}`, one, member.to - 1, { unit }, member));
            }
          }
        }
        types.push(...this.assigned(unit, node, name));
      }
      return merge(types);
    });
  }

  /** What the class itself puts in a property: `$this->p = …`, `$this->p['k'] = …`, `self::$p[] = …`. */
  private assigned(unit: Unit, owner: SyntaxNode, name: string): Type[] {
    const out: Type[] = [];
    for (const node of [...unit.all("AssignmentExpression"), ...unit.all("UpdateExpression")]) {
      if (node.from < owner.from || node.to > owner.to) continue;
      const [target, value] = parts(node).filter((it) => !/Op$/.test(it.name));
      if (!value) continue;
      const steps: (SyntaxNode | null)[] = [];
      let at: SyntaxNode | undefined = target;
      while (at?.name === "SubscriptExpression") {
        const [base, index]: SyntaxNode[] = parts(at);
        steps.unshift(index ?? null);
        at = base;
      }
      if (at?.name !== "MemberExpression" && at?.name !== "ScopedExpression") continue;
      const [base, field] = parts(at);
      if (!base || !field || unit.of(field).replace(/^\$/, "") !== name || !/^(\$this|self|static)$/i.test(unit.of(base))) continue;
      out.push(this.nest(steps, () => this.type(value, { unit }), { unit }));
    }
    return out;
  }

  /** `$a['x'][] = value` as a type of `$a`. */
  private nest(steps: (SyntaxNode | null)[], value: Lazy, context: Context): Type {
    const [step, ...rest] = steps;
    if (step === undefined) return value();
    const out = named("array");
    const inner = rest.length ? () => this.nest(rest, value, context) : value;
    if (step) this.set(out, step, inner, context);
    else out.items.push(inner);
    return out;
  }

  private scoped(node: SyntaxNode, context: Context): Type {
    const { unit } = context;
    const [left, member] = parts(node);
    if (!left || !member) return none();
    const name = unit.of(member);
    const owners = /^(Name|QualifiedName)$/.test(left.name) ? this.named(unit.of(left), node, context) : this.type(left, context);
    if (name === "class") return named("string");
    return merge([...owners.classes].map((owner) => {
      if (name.startsWith("$")) return this.property(owner, name.slice(1));
      for (const found of this.lineage(owner)) {
        for (const it of Engine.members(found)) {
          if (it.name === "EnumCase" && found.unit.of(it.getChild("Name") ?? it) === name) return ofClass(found.name);
          if (it.name !== "ConstDeclaration") continue;
          for (const one of it.getChildren("VariableDeclarator")) {
            const [label, value] = parts(one).filter((part) => part.name !== "AssignOp");
            if (label && found.unit.of(label) === name) return this.type(value, { unit: found.unit });
          }
        }
      }
      return none();
    }));
  }

  private constant(name: string, unit: Unit): Type {
    if (/^\\?(true|false)$/i.test(name)) return named("bool");
    if (/^\\?null$/i.test(name)) return named("null");
    // Those of the same file. The index does not know the others.
    for (const node of unit.all("ConstDeclaration")) {
      if (node.parent?.name === "DeclarationList") continue;
      for (const one of node.getChildren("VariableDeclarator")) {
        const [label, value] = parts(one).filter((it) => it.name !== "AssignOp");
        if (label && unit.of(label) === name) return this.type(value, { unit });
      }
    }
    return none();
  }

  // Variables

  /** What a variable holds at `at`. */
  variable(name: string, node: SyntaxNode, at: number, context: Context, scope = context.unit.scope(node)): Type {
    const { unit } = context;
    if (name === "$this") return this.named("static", node, context);
    return this.guarded(`variable ${unit.path}:${unit.shift}:${scope.from}:${name}:${at}`, () => {
      const types: Type[] = [];
      const writes = unit.writes(scope).get(name) ?? [];
      const loop = up(node, (it) => /^(For|Foreach|While|DoWhile|Do)Statement$/.test(it.name) && it.from >= scope.from);
      let outermost = loop;
      for (let next = loop; next; next = up(next, (it) => /^(For|Foreach|While|DoWhile|Do)Statement$/.test(it.name) && it.from >= scope.from)) outermost = next;
      // Most calls change nothing, and finding out may need other files: they go last.
      const given: Write[] = [];
      const add = (write: Write) => write.value.how === "call" ? void given.push(write) : void types.push(this.written(write, context));
      for (const write of writes) {
        // Later in the same loop is earlier in its next turn.
        if (write.from > at && outermost && write.to <= outermost.to) add(write);
      }
      let known = false;
      for (const write of writes.filter((it) => it.to <= at).reverse()) {
        add(write);
        const { block } = write;
        if (!write.steps.length && block && block.from <= at && at <= block.to) {
          known = true;
          break;
        }
      }
      if (!known) types.push(this.outside(name, scope, context));
      for (const write of given) types.push(this.written(write, context));
      return merge(types);
    });
  }

  private written(write: Write, context: Context): Type {
    const { value } = write;
    const start = (): Type => {
      if (value.how === "type") return this.tag(value.tag, context.unit, context.unit.tree.resolveInner(write.from, 1));
      if (value.how === "class") return this.declared(value.node, context.unit);
      if (value.how === "call") return this.changed(value.node, value.at, context);
      if (value.how === "loop") return listOf(() => this.variable(value.name, value.node.lastChild!, value.node.to, context));
      const type = this.type(value.node, context);
      if (value.how === "value") return type;
      if (value.how === "element") return all(elements(type));
      const names = [...type.keys.keys()];
      return names.length ? { ...named("string"), texts: new Set(names) } : named("int", "string");
    };
    const taken = () => (write.take ?? []).reduce<Type>(
      (type, step) => typeof step === "number" ? this.inside(type, none, String(step)) : this.inside(type, () => this.type(step, context), literal(context.unit, step)),
      start(),
    );
    const type = this.nest(write.steps, taken, context);
    return write.tag ? merge([type, this.tag(write.tag, context.unit, context.unit.tree.resolveInner(write.from, 1))]) : type;
  }

  /** What a call leaves in an argument that the function takes by reference, as in `function fill(&$row)`. */
  private changed(call: SyntaxNode, at: number | string, context: Context): Type {
    const args = this.args(call, context);
    return merge(this.targets(call, context).map(({ node: fn, unit }) => {
      const params = parts(fn.getChild("ParamList") ?? fn).filter((it) => /Parameter$/.test(it.name));
      const name = (it: SyntaxNode) => unit.of(it.getChild("VariableName") ?? it);
      const param = typeof at === "number" ? params[at] : params.find((it) => name(it) === `$${at}`);
      const body = fn.getChild("Block");
      if (!param?.getChild("&") || param.name === "VariadicParameter" || !body) return none();
      return this.guarded(`changed ${unit.path}:${fn.from}:${name(param)}`, () =>
        this.variable(name(param), body, body.to - 1, { unit, frame: { fn, unit, args } }, fn));
    }));
  }

  /** The functions a call or `new` may run. */
  private targets(call: SyntaxNode, context: Context): { node: SyntaxNode; unit: Unit }[] {
    const { unit } = context;
    if (call.name === "NewExpression") {
      const name = child(call, "Name", "QualifiedName");
      return name ? [...this.named(unit.of(name), call, context).classes].flatMap((it) => this.methods(it, "__construct")) : [];
    }
    const target = call.firstChild;
    if (!target) return [];
    if (target.name === "Name" || target.name === "QualifiedName") {
      for (const full of unit.functionNames(unit.of(target))) {
        const own = this.functions(full);
        if (own.length) return own;
      }
    } else if (target.name === "MemberExpression" || target.name === "ScopedExpression") {
      const [base, label] = parts(target);
      if (!base || !label) return [];
      const owners = /^(Name|QualifiedName)$/.test(base.name) ? this.named(unit.of(base), call, context) : this.type(base, context);
      return [...owners.classes].flatMap((it) => this.methods(it, unit.of(label)));
    } else if (target.name === "VariableName") {
      const write = (unit.writes(unit.scope(target)).get(unit.of(target)) ?? []).filter((it) => it.to <= target.from && !it.steps.length && it.value.how === "value").at(-1);
      if (write?.value.how === "value" && write.value.node.name === "FunctionExpression") return [{ node: write.value.node, unit }];
    }
    return [];
  }

  /** The nearest method with a body. */
  private methods(owner: string, name: string): { node: SyntaxNode; unit: Unit }[] {
    for (const { unit, node, name: label } of this.lineage(owner)) {
      for (const it of Engine.members({ unit, node, name: label })) {
        const own = it.name === "MethodDeclaration" && it.getChild("Name");
        if (own && it.getChild("Block") && unit.of(own).toLowerCase() === name.toLowerCase()) return [{ node: it, unit }];
      }
    }
    return [];
  }

  /** A variable that nothing in the function sets for sure: a parameter, or one of the code around a closure. */
  private outside(name: string, scope: SyntaxNode, context: Context): Type {
    const { unit } = context;
    const params = parts(scope.getChild("ParamList") ?? scope).filter((it) => /Parameter$/.test(it.name));
    const index = params.findIndex((it) => it.getChild("VariableName") && unit.of(it.getChild("VariableName")!) === name);
    if (index >= 0) return this.parameter(scope, params[index], index, context);
    const closes = scope.name === "ArrowFunction" ||
      (scope.name === "FunctionExpression" && (scope.getChild("UseList")?.getChildren("VariableName") ?? []).some((it) => unit.of(it) === name));
    return closes ? this.variable(name, scope, scope.from, { unit }) : none();
  }

  private parameter(fn: SyntaxNode, param: SyntaxNode, index: number, context: Context): Type {
    const { unit, frame } = context;
    const name = unit.of(param.getChild("VariableName")!);
    const value = param.getChild("AssignOp") ? last(param) : undefined;
    const own = [this.declared(param, unit), this.type(value, { unit })];
    for (const tag of unit.tags(fn)) if (tag.name === "param" && tag.variable === name) own.push(this.tag(tag, unit, fn));
    const rest = param.name === "VariadicParameter";
    const given = (args: Frame["args"]): Type => {
      if (rest) return listOf(...[...args].filter(([at]) => typeof at === "number" && at >= index).map(([, it]) => it));
      return (args.get(name.slice(1)) ?? args.get(index))?.() ?? none();
    };
    if (frame && frame.unit === unit && frame.fn.from === fn.from) return merge([...own, given(frame.args)]);
    const from = fn.name === "FunctionExpression" || fn.name === "ArrowFunction"
      ? this.callback(fn, index, unit)
      : merge(this.callers(fn, unit).map(({ args }) => given(args)));
    return merge([...(rest ? [] : own), from]);
  }

  /** What a built-in function such as `array_map` calls a closure with. */
  private callback(fn: SyntaxNode, index: number, unit: Unit): Type {
    const list = fn.parent?.name === "ArgList" ? fn.parent : fn.parent?.name === "NamedArgument" ? fn.parent.parent : undefined;
    const name = list?.parent?.name === "CallExpression" && list.parent.firstChild;
    if (!list || !name || !/^(Name|QualifiedName)$/.test(name.name)) return none();
    const args = parts(list);
    const position = args.findIndex((it) => it.from <= fn.from && fn.to <= it.to);
    return callbackValue(unit.of(name).replace(/^\\/, "").toLowerCase(), position, index, args.map((it) => () => this.type(it, { unit })), this.caller(args[position], { unit }));
  }

  /** Every call of a function or method in the project, up to a limit, with what it passes. */
  private callers(fn: SyntaxNode, unit: Unit): { args: Frame["args"] }[] {
    const label = fn.getChild("Name");
    if (!label) return [];
    const name = unit.of(label);
    const owner = fn.name === "MethodDeclaration" ? this.classAround(unit, label) : undefined;
    const creates = owner && name.toLowerCase() === "__construct";
    const searched = (creates ? owner.name.split("\\").pop()! : name).toLowerCase();
    const full = unit.namespace ? `${unit.namespace}\\${name}` : name;
    const out: { args: Frame["args"] }[] = [];
    // Generic method names can occur in thousands of unrelated files. Prefer the
    // declaring file and bound candidate files even when none of the calls matches.
    const files = new Set([unit.path]);
    for (const path of this.project.calling(searched)) {
      if (files.size >= 12) break;
      files.add(path);
    }
    for (const path of files) {
      if (this.expired()) break;
      const at = path === unit.path ? unit.outer?.unit ?? unit : this.project.unit(path);
      for (const call of at?.all(creates ? "NewExpression" : "CallExpression") ?? []) {
        if (out.length >= this.limits.callers || this.expired()) return out;
        const target = creates ? child(call, "Name", "QualifiedName") : call.firstChild;
        if (!target || !this.calls(target, name, full, owner, at!, creates)) continue;
        out.push({ args: this.args(call, { unit: at! }) });
      }
    }
    return out;
  }

  private calls(target: SyntaxNode, name: string, full: string, owner: Found | undefined, unit: Unit, creates?: boolean): boolean {
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    if (!owner) return /^(Name|QualifiedName)$/.test(target.name) && same(unit.of(target).split("\\").pop()!, name) && unit.functionNames(unit.of(target)).some((it) => same(it, full));
    if (creates) return [...this.named(unit.of(target), target, { unit }).classes].some((it) => same(it, owner.name));
    if (target.name !== "MemberExpression" && target.name !== "ScopedExpression") return false;
    const [base, method] = parts(target);
    if (!method || !same(unit.of(method), name)) return false;
    const type = /^(Name|QualifiedName)$/.test(base.name) ? this.named(unit.of(base), target, { unit }) : this.type(base, { unit });
    // An object nothing is known about may well be this one.
    if (!type.classes.size) return true;
    return [...type.classes].some((it) => this.lineage(it).some((found) => same(found.name, owner.name)) || this.lineage(owner.name).some((found) => same(found.name, it)));
  }

  private args(call: SyntaxNode, context: Context): Frame["args"] {
    const out: Frame["args"] = new Map();
    parts(call.getChild("ArgList") ?? call).forEach((arg, index) => {
      const name = arg.name === "NamedArgument" ? arg.getChild("Name") : null;
      if (call.getChild("ArgList")) out.set(name ? context.unit.of(name) : index, () => this.type(arg, context));
    });
    return out;
  }

  // Calls

  private call(node: SyntaxNode, context: Context): Type {
    const { unit } = context;
    const target = node.firstChild;
    const list = node.getChild("ArgList");
    if (!target || !list) return none();
    // `strlen(...)` is a closure, not a call.
    if (list.getChild("SpreadArgument") && parts(list).length === 1 && !last(list)?.firstChild?.nextSibling) return ofClass("Closure");
    const args = this.args(node, context);
    if (target.name === "Name" || target.name === "QualifiedName") {
      const name = unit.of(target);
      for (const full of unit.functionNames(name)) {
        const own = this.functions(full);
        if (own.length) return merge(own.map((it) => this.returned(it.node, it.unit, args)));
      }
      const known = builtins[name.replace(/^\\/, "").toLowerCase()];
      const nodes = parts(list);
      return known ? known(nodes.map((it) => () => this.type(it, context)), {
        call: (index, given) => this.caller(nodes[index], context)(given),
        variable: (it) => this.variable(`$${it}`, node, node.from, context),
      }) : none();
    }
    if (target.name === "MemberExpression" || target.name === "ScopedExpression") {
      const [base, label] = parts(target);
      if (!base || !label) return none();
      const owners = /^(Name|QualifiedName)$/.test(base.name) ? this.named(unit.of(base), node, context) : this.type(base, context);
      return merge([...owners.classes].map((owner) => this.method(owner, unit.of(label), args)));
    }
    return this.caller(target, context)([...args.values()]);
  }

  private functions(full: string): Found[] {
    const key = `function ${full}`.toLowerCase();
    const known = this.classes.get(key);
    if (known) return known;
    const out: Found[] = [];
    this.classes.set(key, out);
    for (const path of this.project.declaring(full.split("\\").pop()!.toLowerCase())) {
      if (this.expired()) break;
      const unit = this.project.unit(path);
      for (const node of unit?.all("FunctionDefinition") ?? []) {
        const found = this.found(unit!, node);
        if (found?.name.toLowerCase() === full.toLowerCase()) out.push(found);
      }
    }
    return out;
  }

  private method(owner: string, name: string, args: Frame["args"]): Type {
    const types: Type[] = [];
    for (const found of this.lineage(owner)) {
      for (const node of Engine.members(found)) {
        const label = node.name === "MethodDeclaration" && node.getChild("Name");
        if (!label || found.unit.of(label).toLowerCase() !== name.toLowerCase()) continue;
        const type = this.returned(node, found.unit, args);
        types.push(/\bstatic\b|\$this/.test(this.returnText(node, found.unit)) ? merge([type, ofClass(owner)]) : type);
        // The nearest one with a body hides the rest.
        if (node.getChild("Block")) return merge(types);
      }
    }
    return merge(types);
  }

  /** What a function gives back when called with `args`. */
  private returned(fn: SyntaxNode, unit: Unit, args: Frame["args"]): Type {
    return this.guarded(`returned ${unit.path}:${fn.from}`, () => {
      const types = [this.declared(fn, unit)];
      for (const tag of unit.tags(fn)) if (tag.name === "return") types.push(this.tag(tag, unit, fn));
      const context = { unit, frame: { fn, unit, args } };
      if (fn.name === "ArrowFunction") types.push(this.type(last(fn), context));
      const mine = (node: SyntaxNode) => node.from >= fn.from && node.to <= fn.to && unit.scope(node).from === fn.from;
      for (const node of unit.all("ReturnStatement")) if (mine(node)) types.push(this.type(parts(node)[1], context));
      for (const node of unit.all("YieldExpression")) {
        if (!mine(node)) continue;
        const given = parts(node).at(-1);
        if (given?.name === "Pair") types.push(listOf(() => this.type(last(given), context)));
        else if (given && given.name !== "yield") types.push(/^yield\s+from/i.test(unit.of(node)) ? this.type(given, context) : listOf(() => this.type(given, context)));
      }
      return merge(types);
    });
  }

  /** Calls what an expression stands for: a closure, or the name of a function or method. */
  private caller(node: SyntaxNode | undefined, context: Context): Callback {
    return (given) => {
      let at = node?.name === "NamedArgument" || node?.name === "ParenthesizedExpression" ? last(node) : node;
      if (!at) return none();
      const { unit } = context;
      const args = new Map<string | number, Lazy>(given.map((it, index) => [index, it]));
      if (at.name === "VariableName") {
        const name = unit.of(at);
        // The closure it was last set to.
        const write = (unit.writes(unit.scope(at)).get(name) ?? []).filter((it) => it.to <= at!.from && !it.steps.length && it.value.how === "value").at(-1);
        if (write?.value.how !== "value") return none();
        at = write.value.node;
      }
      if (at.name === "ArrowFunction" || at.name === "FunctionExpression") return this.returned(at, unit, args);
      if (at.name === "CallExpression") {
        const target = at.firstChild;
        if (target?.name === "Name") return this.byName(unit.of(target), args, unit);
        if (target?.name === "MemberExpression" || target?.name === "ScopedExpression") return this.onObject(parts(target), args, context, target);
      }
      const name = literal(unit, at);
      if (name !== undefined) {
        const [owner, method] = name.split("::");
        return method ? this.method(owner.replace(/^\\/, ""), method, args) : this.byName(name, args, unit);
      }
      if (at.name === "ArrayExpression") {
        const [object, method] = entries(at);
        const label = literal(unit, method);
        if (object && label) return merge([...this.type(object, context).classes].map((it) => this.method(it, label, args)));
      }
      return none();
    };
  }

  private byName(name: string, args: Frame["args"], unit: Unit): Type {
    const own = unit.functionNames(name).flatMap((it) => this.functions(it));
    if (own.length) return merge(own.map((it) => this.returned(it.node, it.unit, args)));
    return builtins[name.replace(/^\\/, "").toLowerCase()]?.([...args.values()], { call: none, variable: none }) ?? none();
  }

  private onObject([base, label]: SyntaxNode[], args: Frame["args"], context: Context, at: SyntaxNode): Type {
    const { unit } = context;
    const owners = /^(Name|QualifiedName)$/.test(base.name) ? this.named(unit.of(base), at, context) : this.type(base, context);
    return merge([...owners.classes].map((owner) => this.method(owner, unit.of(label), args)));
  }

  // For the popup

  /** The type a method or property is written with, for the right edge of a row. */
  returnText(node: SyntaxNode, unit: Unit): string {
    const declared = child(node, "NamedType", "OptionalType", "UnionType", "IntersectionType");
    if (declared) return unit.of(declared);
    const comment = node.prevSibling?.name === "BlockComment" ? unit.of(node.prevSibling) : "";
    return /@(?:return|var)\s+(\S+)/.exec(comment)?.[1] ?? "";
  }
}
