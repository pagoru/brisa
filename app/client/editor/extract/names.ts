/** A name for a new variable, from the expression it takes. */
import type { SyntaxNode } from "@lezer/common";
import { isName } from "../rename";
import type { Language } from "./extract";

const KEYWORDS: Record<Language, Set<string>> = {
  js: new Set(),
  php: new Set(["this"]),
  rust: new Set(
    ("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref " +
      "return self Self static struct super trait true type unsafe use where while abstract become box do final macro override priv " +
      "try typeof unsized virtual yield gen").split(" "),
  ),
  lua: new Set("and break do else elseif end false for function goto if in local nil not or repeat return then true until while".split(" ")),
};
const usable = (name: string, language: Language) =>
  (language === "js" ? /^[\p{L}_$][\p{L}\p{N}_$]*$/u : language === "php" ? /^[\p{L}_][\p{L}\p{N}_]*$/u : /^[A-Za-z_]\w*$/).test(name) &&
  !KEYWORDS[language].has(name) && (language !== "js" || isName(name));

const KINDS: [RegExp, string][] = [
  [/^(String|TemplateString|HeredocString|RawString|Char)$/, "text"],
  [/^(Number|Integer|Float)$/, "number"],
  [/^(JSXElement)$/, "element"],
  [/^(ArrowFunction|FunctionExpression|ClosureExpression)$/, "callback"],
  [/^(ArrayExpression)$/, "items"],
  [/^(ObjectExpression|TableExpression)$/, "options"],
  [/^RegExp$/, "pattern"],
];

const lower = (name: string) => (/^[A-Z\d_]+$/.test(name) ? name.toLowerCase() : name.replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]/, (start) => start.toLowerCase()));
const singular = (name: string) => (/[^s]s$/.test(name) && name.length > 3 ? name.replace(/ies$/, "y").replace(/s$/, "") : name);

/** The last name in what an expression reads or calls. */
function named(node: SyntaxNode | null, text: (n: { from: number; to: number }) => string): string | undefined {
  if (!node) return;
  const last = node.lastChild;
  switch (node.name) {
    case "VariableName":
    case "Identifier":
    case "Name":
    case "PropertyName":
    case "FieldIdentifier":
    case "TypeIdentifier":
    case "ClassMemberName":
      return text(node).replace(/^[$#]+/, "");
    case "MemberExpression":
    case "SubscriptExpression":
    case "IndexExpression":
      if (last?.name !== "]") return named(last, text);
      if (last.prevSibling?.name === "String") return text(last.prevSibling).slice(1, -1);
      return singular(named(node.firstChild, text) ?? "");
    case "FieldExpression":
    case "ScopedIdentifier":
    case "ScopedExpression":
      return named(last, text);
    case "CallExpression":
      return named(node.firstChild, text)?.replace(/^(get|fetch|find|create|to|load|read|make|build|compute|calculate|parse)_?(?=[A-Z]|(?<=_)[a-z])/, "");
    case "NewExpression":
      return named(node.firstChild?.nextSibling ?? null, text);
    case "GenericFunction":
    case "InstantiationExpression":
    case "TryExpression":
    case "AwaitExpression":
    case "PostfixExpression":
    case "ParenthesizedExpression":
    case "ReferenceExpression":
    case "CastExpression":
    case "CloneExpression":
      for (let child = node.firstChild; child; child = child.nextSibling) {
        const found = named(child, text);
        if (found) return found;
      }
  }
}

const COMPARES = /^(CompareOp|LogicOp|not|instanceof|in)$/;

/** The first name that is free and fits. */
export function suggest(node: SyntaxNode, language: Language, text: (n: { from: number; to: number }) => string, taken: Set<string>) {
  while (node.name === "ParenthesizedExpression" && node.firstChild?.nextSibling) node = node.firstChild.nextSibling;
  const wanted: string[] = [];
  const own = named(node, text);
  if (own) wanted.push(own);
  if (own && /^(MemberExpression|FieldExpression)$/.test(node.name)) {
    const owner = named(node.firstChild, text);
    if (owner) wanted.push(`${owner}${own[0].toUpperCase()}${own.slice(1)}`);
  }
  const kind = KINDS.find(([names]) => names.test(node.name))?.[1];
  // A short text can be its own name.
  if (kind === "text" && /^.[A-Za-z][A-Za-z_-]{2,19}.$/.test(text(node))) wanted.push(text(node).slice(1, -1).replace(/-+(\w?)/g, (_, c) => c.toUpperCase()));
  if (kind) wanted.push(kind);
  if (/^(Binary|Unary)Expression$/.test(node.name)) {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (COMPARES.test(child.name) || /^(==|~=|<|>|<=|>=|not)$/.test(text(child))) wanted.push("condition");
    }
    wanted.push("result");
  }
  wanted.push("value");
  const names = wanted.map((name) => {
    const clean = lower(name);
    return language === "rust" ? clean.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase() : clean;
  }).filter((name) => usable(name, language));
  for (const name of names) if (!taken.has(name)) return name;
  for (let i = 2;; i++) if (!taken.has(`${names[0]}${i}`)) return `${names[0]}${i}`;
}
