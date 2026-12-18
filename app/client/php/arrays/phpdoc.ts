/** The types written in PHPDoc: array shapes, lists, unions, and the sample values of deep-assoc-completion. */
import { addKey, listOf, merge, named, none, ofClass, text, type Place, type Type } from "./types";

export type Tag = {
  name: "return" | "param" | "var" | "property";
  /** The variable it is about, with its `$`. */
  variable?: string;
  type: Type;
  /** A PHP expression whose value is an example, and where it starts in the file. */
  sample?: { code: string; from: number };
};

const SCALARS: Record<string, string> = {
  int: "int", integer: "int", "positive-int": "int", "non-negative-int": "int", "negative-int": "int", "int-mask": "int",
  float: "float", double: "float", bool: "bool", boolean: "bool", true: "bool", false: "bool", null: "null", void: "void",
  string: "string", "non-empty-string": "string", "class-string": "string", "numeric-string": "string", "literal-string": "string",
  array: "array", list: "array", "non-empty-array": "array", "non-empty-list": "array", iterable: "array", "associative-array": "array",
  callable: "callable", resource: "resource", object: "object", mixed: "mixed", scalar: "scalar", never: "never", "array-key": "string",
};

type Read = { type: Type; end: number };

/** Reads a type at `start` of `source`. `resolve` turns a class name into its full name. */
export function readType(source: string, start: number, place: (from: number, to: number) => Place, resolve: (name: string) => string): Read {
  let at = start;
  /** Deeply nested nonsense stops here instead of filling the stack. */
  let depth = 0;
  const space = () => { while (/\s/.test(source[at] ?? "")) at++; };
  const eat = (token: string) => {
    space();
    if (!source.startsWith(token, at)) return false;
    at += token.length;
    return true;
  };
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const found = pattern.exec(source);
    if (found) at = pattern.lastIndex;
    return found?.[0];
  };
  const NAME = /\\?[A-Za-z_][\w-]*(?:\\[A-Za-z_]\w*)*/y;
  const QUOTED = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/y;
  const unquote = (it: string) => it.slice(1, -1).replace(/\\(['"\\])/g, "$1");

  function union(): Type {
    if (depth >= 20) return none();
    depth++;
    const types = [atom()];
    for (;;) {
      const back = at;
      space();
      if (source[at] !== "|" && source[at] !== "&") { at = back; break; }
      at++;
      types.push(atom());
    }
    depth--;
    return merge(types);
  }

  function shape(): Type {
    const out = named("array");
    for (let index = 0; !eat("}") && at < source.length;) {
      const before = at;
      space();
      if (eat("...")) { if (source[at] === "<") { at++; union(); while (eat(",")) union(); eat(">"); } eat(","); continue; }
      const from = at;
      const quoted = match(QUOTED);
      const name = quoted ?? match(/[\w$-]+/y);
      const to = at;
      eat("?");
      if (name !== undefined && eat(":") && source[at] !== ":") {
        const type = union();
        const inner = quoted ? 1 : 0;
        addKey(out, quoted ? unquote(quoted) : name, [() => type], [place(from + inner, to - inner)]);
      } else {
        at = from;
        const type = union();
        addKey(out, String(index++), [() => type], []);
      }
      eat(",");
      if (at === before) break;
    }
    return out;
  }

  function atom(): Type {
    space();
    let type: Type;
    if (eat("?")) {
      if (depth >= 20) return none();
      depth++;
      type = merge([atom(), named("null")]);
      depth--;
    }
    else if (eat("(")) { type = union(); eat(")"); }
    else {
      const quoted = match(QUOTED);
      if (quoted !== undefined) type = text(unquote(quoted));
      else if (match(/-?\d[\d_.]*/y) !== undefined) type = named("int");
      else {
        const name = match(NAME);
        if (name === undefined) return none();
        const scalar = Object.hasOwn(SCALARS, name.toLowerCase()) ? SCALARS[name.toLowerCase()] : undefined;
        type = scalar ? named(scalar) : name.includes("-") ? none() : ofClass(resolve(name));
        if (source[at] === "{" && scalar === "array") { at++; type = shape(); }
        else if (source[at] === "<") {
          at++;
          const args = [union()];
          while (eat(",")) args.push(union());
          eat(">");
          const value = args[args.length - 1];
          if (scalar === "array" || !scalar) {
            const keyed = scalar === "array" && args.length > 1 ? [...args[0].texts] : [];
            if (keyed.length) for (const key of keyed) addKey(type, key, [() => value], []);
            else type = { ...type, items: [() => value] };
          }
        } else if (source[at] === "(" && scalar === "callable") {
          for (let open = 0; at < source.length;) {
            if (source[at] === "(") open++;
            if (source[at++] === ")" && --open === 0) break;
          }
          if (eat(":")) union();
        } else if (source.startsWith("::", at)) { at += 2; match(/[\w*]+/y); type = none(); }
      }
    }
    while (source.startsWith("[]", at)) {
      at += 2;
      const item = type;
      type = listOf(() => item);
    }
    return type;
  }

  return { type: union(), end: at };
}

/** The tags of a `/** … *​/` comment that starts at `offset` of its file. */
export function readTags(comment: string, offset: number, path: string, resolve: (name: string) => string): Tag[] {
  if (!comment.startsWith("/**")) return [];
  // The stars at the start of lines become spaces, so that every offset stays right.
  const source = comment.replace(/\*\/$/, "  ").replace(/^\/\*\*/, "   ").replace(/^([ \t]*)\*/gm, "$1 ");
  const place = (from: number, to: number) => ({ path, from: offset + from, to: offset + to });
  const tags: Tag[] = [];
  for (const found of source.matchAll(/@(?:phpstan-|psalm-)?(return|param|var|property)(?:-read|-write)?(?=\s)/g)) {
    const start = found.index + found[0].length;
    const next = /\n\s*@(?!type\b)\w/g;
    next.lastIndex = start;
    const end = next.exec(source)?.index ?? source.length;
    const body = source.slice(0, end);
    const skip = (at: number) => at + /^\s*/.exec(body.slice(at))![0].length;
    let at = skip(start);
    let type = none();
    if (body[at] !== "$" && body[at] !== "=" && body[at] !== "[") ({ type, end: at } = readType(body, at, place, resolve));
    at = skip(at);
    const variable = /^(?:&|\.\.\.)*(\$\w+)/.exec(body.slice(at));
    if (variable) at = skip(at + variable[0].length);
    const tag: Tag = { name: found[1] as Tag["name"], type, ...(variable ? { variable: variable[1] } : {}) };
    // WordPress documents an array as a block of @type lines. Keep their original
    // offsets so Go to Definition can select the key, even in a nested block.
    if (body[at] === "{") {
      const stack = [type];
      const fields = /^\s*(?:@type[ \t]+|\})/gm;
      fields.lastIndex = at + 1;
      for (let field; stack.length && (field = fields.exec(body));) {
        if (field[0].endsWith("}")) {
          stack.pop();
          continue;
        }
        const entry = readType(body, fields.lastIndex, place, resolve);
        const label = /^\s*\$([\w-]+)/.exec(body.slice(entry.end));
        if (!label) continue;
        const to = entry.end + label[0].length;
        addKey(stack.at(-1)!, label[1], [() => entry.type], [place(to - label[1].length, to)]);
        if (/^[ \t]*\{/.test(body.slice(to))) stack.push(entry.type);
      }
    }
    if (body[at] === "=" && body[at + 1] !== "=") at = skip(at + 1);
    else if (body[at] !== "[") at = end;
    if (at < end && body.slice(at).trim()) tag.sample = { code: body.slice(at), from: offset + at };
    tags.push(tag);
  }
  return tags;
}
