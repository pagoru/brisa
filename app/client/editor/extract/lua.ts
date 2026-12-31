/**
 * A syntax tree for Lua: the editor's grammar only splits it into words. Its names are the ones of the
 * JavaScript grammar where both have the same thing. Lua 5.1 to 5.4 and LuaJIT.
 */
import { NodeType, Tree } from "@lezer/common";

type Node = { name: string; from: number; to: number; children: Node[] };
type Token = { kind: "name" | "word" | "number" | "string" | "op" | "end"; text: string; from: number; to: number };

const WORDS = new Set(
  "and break do else elseif end false for function goto if in local nil not or repeat return then true until while".split(" "),
);
const TOKEN =
  /(\s+|--\[(=*)\[[^]*?\]\2\]|--[^\n]*|#![^\n]*)|([A-Za-z_]\w*)|(0[xX][\da-fA-F.]+(?:[pP][+-]?\d+)?\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\w*)|(\[(=*)\[[^]*?\]\6\]|"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*')|(\.\.\.|\.\.|::|<<|>>|\/\/|[=~<>]=|[-+*/%^#&~|<>=(){}[\];:,.])/y;

function tokens(text: string) {
  const all: Token[] = [];
  for (let at = 0; at < text.length;) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(text);
    if (!m) throw new SyntaxError(`Lua: unexpected ${text[at]}`);
    const kind = m[3] ? (WORDS.has(m[3]) ? "word" : "name") : m[4] ? "number" : m[5] ? "string" : "op";
    if (!m[1]) all.push({ kind, text: m[0], from: at, to: TOKEN.lastIndex });
    at = TOKEN.lastIndex;
  }
  return [...all, { kind: "end", text: "", from: text.length, to: text.length } as Token];
}

/** How tight each operator binds, to its left and to its right. */
const BINARY = new Map<string, [number, number]>(Object.entries({
  or: [1, 1], and: [2, 2], "<": [3, 3], ">": [3, 3], "<=": [3, 3], ">=": [3, 3], "~=": [3, 3], "==": [3, 3],
  "|": [4, 4], "~": [5, 5], "&": [6, 6], "<<": [7, 7], ">>": [7, 7], "..": [9, 8], "+": [10, 10], "-": [10, 10],
  "*": [11, 11], "/": [11, 11], "//": [11, 11], "%": [11, 11], "^": [14, 13],
}));
const UNARY = 12;

function parse(text: string): Node {
  const all = tokens(text);
  let at = 0;
  const is = (text: string) => all[at].text === text && all[at].kind !== "string";
  const leaf = (name: string): Node => {
    const { from, to } = all[at++];
    return { name, from, to, children: [] };
  };
  const take = (text: string) => {
    if (!is(text)) throw new SyntaxError(`Lua: expected ${text}`);
    return leaf(text);
  };
  const node = (name: string, children: Node[]): Node => ({ name, from: children[0].from, to: children.at(-1)!.to, children });
  const name = (as: string) => {
    if (all[at].kind !== "name") throw new SyntaxError("Lua: expected a name");
    return leaf(as);
  };
  const list = (one: () => Node) => {
    const found = [one()];
    while (is(",")) found.push(leaf(","), one());
    return found;
  };

  const block = (): Node => {
    const children: Node[] = [];
    const from = all[at - 1]?.to ?? 0;
    while (all[at].kind !== "end" && !["end", "else", "elseif", "until"].some(is)) children.push(statement());
    return { name: "Block", from, to: all[at].from, children };
  };

  const body = (): Node[] => {
    const params = [take("(")];
    while (!is(")")) params.push(is("...") ? leaf("...") : is(",") ? leaf(",") : name("VariableDefinition"));
    params.push(take(")"));
    return [node("ParamList", params), block(), take("end")];
  };

  const args = (): Node => {
    if (all[at].kind === "string") return node("ArgList", [leaf("String")]);
    if (is("{")) return node("ArgList", [table()]);
    return node("ArgList", [take("("), ...(is(")") ? [] : list(expression)), take(")")]);
  };

  const table = (): Node => {
    const children = [take("{")];
    while (!is("}")) {
      if (is(",") || is(";")) children.push(leaf(","));
      else if (is("[")) children.push(node("Property", [take("["), expression(), take("]"), take("="), expression()]));
      else if (all[at].kind === "name" && all[at + 1].text === "=") children.push(node("Property", [leaf("PropertyName"), take("="), expression()]));
      else children.push(expression());
    }
    return node("TableExpression", [...children, take("}")]);
  };

  /** What can be called or indexed. */
  const suffixed = (): Node => {
    let left = is("(") ? node("ParenthesizedExpression", [take("("), expression(), take(")")]) : name("VariableName");
    for (;;) {
      if (is(".")) left = node("MemberExpression", [left, leaf("."), name("PropertyName")]);
      else if (is("[")) left = node("SubscriptExpression", [left, leaf("["), expression(), take("]")]);
      else if (is(":")) {
        left = node("MemberExpression", [left, leaf(":"), name("PropertyName")]);
        left = node("CallExpression", [left, args()]);
      } else if (is("(") || is("{") || all[at].kind === "string") left = node("CallExpression", [left, args()]);
      else return left;
    }
  };

  const simple = (): Node => {
    if (all[at].kind === "number") return leaf("Number");
    if (all[at].kind === "string") return leaf("String");
    if (is("true") || is("false")) return leaf("BooleanLiteral");
    if (is("nil") || is("...")) return leaf(all[at].text);
    if (is("{")) return table();
    if (is("function")) return node("FunctionExpression", [leaf("function"), ...body()]);
    return suffixed();
  };

  const expression = (limit = 0): Node => {
    let left = ["not", "-", "#", "~"].some(is) ? node("UnaryExpression", [leaf("Operator"), expression(UNARY)]) : simple();
    for (;;) {
      const power = all[at].kind === "string" ? undefined : BINARY.get(all[at].text);
      if (!power || power[0] <= limit) return left;
      left = node("BinaryExpression", [left, leaf("Operator"), expression(power[1])]);
    }
  };

  const statement = (): Node => {
    if (is(";") || is("break")) return leaf("Statement");
    if (is("::")) return node("Statement", [leaf("::"), name("Label"), take("::")]);
    if (is("goto")) return node("Statement", [leaf("goto"), name("Label")]);
    if (is("do")) return node("DoBlock", [leaf("do"), block(), take("end")]);
    if (is("while")) return node("WhileStatement", [leaf("while"), expression(), take("do"), block(), take("end")]);
    if (is("repeat")) return node("RepeatStatement", [leaf("repeat"), block(), take("until"), expression()]);
    if (is("if")) {
      const parts = [leaf("if"), expression(), take("then"), block()];
      while (is("elseif")) parts.push(leaf("elseif"), expression(), take("then"), block());
      if (is("else")) parts.push(leaf("else"), block());
      return node("IfStatement", [...parts, take("end")]);
    }
    if (is("for")) {
      const parts = [leaf("for"), ...list(() => name("VariableDefinition")), is("in") ? leaf("in") : take("="), ...list(expression)];
      return node("ForStatement", [...parts, take("do"), block(), take("end")]);
    }
    if (is("function")) {
      const parts = [leaf("function"), name(/^[.:]$/.test(all[at + 1].text) ? "VariableName" : "VariableDefinition")];
      while (is(".") || is(":")) parts.push(leaf("."), name("PropertyName"));
      return node("FunctionStatement", [...parts, ...body()]);
    }
    if (is("return")) {
      const parts = [leaf("return")];
      if (all[at].kind !== "end" && !["end", "else", "elseif", "until", ";"].some(is)) parts.push(...list(expression));
      if (is(";")) parts.push(leaf(";"));
      return node("ReturnStatement", parts);
    }
    if (is("local")) {
      const local = leaf("local");
      if (is("function")) return node("FunctionStatement", [local, leaf("function"), name("VariableDefinition"), ...body()]);
      const names = list(() => {
        const one = name("VariableDefinition");
        return is("<") ? node("Attributed", [one, leaf("<"), name("Attribute"), take(">")]) : one;
      });
      return node("LocalStatement", [local, ...names, ...(is("=") ? [leaf("="), ...list(expression)] : [])]);
    }
    const first = suffixed();
    if (!is("=") && !is(",")) {
      if (first.name !== "CallExpression") throw new SyntaxError("Lua: expected a statement");
      return node("ExpressionStatement", [first]);
    }
    const targets = [first];
    while (is(",")) targets.push(leaf(","), suffixed());
    return node("AssignmentStatement", [node("Targets", targets), take("="), ...list(expression)]);
  };

  const script = block();
  if (all[at].kind !== "end") throw new SyntaxError(`Lua: unexpected ${all[at].text}`);
  return { ...script, name: "Script", from: 0, to: text.length };
}

const types = new Map<string, NodeType>();
const typeOf = (name: string) => {
  if (!types.has(name)) types.set(name, NodeType.define({ id: types.size, name, top: name === "Script" }));
  return types.get(name)!;
};
const toTree = ({ name, from, to, children }: Node): Tree =>
  new Tree(typeOf(name), children.map(toTree), children.map((it) => it.from - from), to - from);

/** Null when the text has a syntax error. */
export function luaTree(text: string) {
  try {
    return toTree(parse(text));
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
}
