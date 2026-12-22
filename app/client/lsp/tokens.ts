/** A language server's semantic tokens as the kinds of name a color scheme has. Pure. */
import type { Named } from "../editor/phpNames";
import { toOffset } from "./convert";

export type Legend = { tokenTypes: string[]; tokenModifiers: string[] };
type Doc = Parameters<typeof toOffset>[0];

/** What Brisa tells a server that it understands. Servers with types of their own send them anyway. */
export const TOKENS = {
  requests: { full: true },
  tokenTypes: ["namespace", "type", "class", "enum", "interface", "struct", "typeParameter", "parameter", "variable", "property", "enumMember", "function", "method", "macro", "keyword", "decorator"],
  tokenModifiers: ["declaration", "definition", "readonly", "static", "abstract", "modification", "documentation", "defaultLibrary"],
  formats: ["relative"],
  overlappingTokenSupport: false,
  multilineTokenSupport: false,
};

/** From the widest to the narrowest. Nothing for what the grammar already colors, such as keywords and strings. */
function rolesOf(type: string, has: (modifier: string) => boolean, rust: boolean): Named["roles"] {
  // A name inside a comment keeps the color of the comment.
  if (has("documentation")) return [];
  switch (type) {
    case "namespace": case "toolModule": return ["className", "namespace"];
    case "class": case "struct": case "union": case "type": return has("abstract") ? ["className", "abstractClass"] : ["className"];
    case "interface": return rust ? ["className", "interface", "trait"] : ["className", "interface"];
    case "enum": return ["className", "enum"];
    case "typeAlias": return ["className", "typeAlias"];
    case "builtinType": return ["keyword", "primitive"];
    case "selfKeyword": case "selfTypeKeyword": return ["keyword"];
    case "typeParameter": return ["typeParameter"];
    case "lifetime": return ["typeParameter", "lifetime"];
    case "enumMember": return ["property", "staticField", "enumMember"];
    case "const": case "constParameter": return ["constant"];
    case "static": return ["global"];
    case "parameter": return has("mutable") ? ["parameter", "reassignedParameter"] : ["parameter"];
    case "variable":
      if (has("global") || has("defaultLibrary")) return ["global"];
      if (has("readonly") || has("constant")) return ["variable", "constant"];
      return has("mutable") ? ["variable", "reassignedVariable"] : ["variable"];
    case "property": return has("static") ? ["property", "staticField"] : ["property"];
    case "function":
      // rust-analyzer calls `Type::make` a function.
      if (has("associated")) return ["function", "method", "staticMethod"];
      return has("declaration") || has("definition") ? ["function"] : ["function", "call"];
    case "method": return has("static") ? ["function", "method", "staticMethod"] : ["function", "method"];
    case "macro": case "procMacro": case "macroBang": return ["special"];
    case "decorator": case "derive": case "deriveHelper": case "attribute": case "builtinAttribute": return ["meta"];
    default: return [];
  }
}

/** Five numbers per token: lines and characters since the one before, length, type and modifiers. */
export function toNames(data: number[], { tokenTypes, tokenModifiers }: Legend, doc: Doc, rust = false): Named[] {
  const found: Named[] = [];
  const known = new Map<string, Named["roles"]>();
  let line = 0;
  let character = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const [down, right, length, type, bits] = data.slice(i, i + 5);
    if (down) character = 0;
    line += down;
    character += right;
    const key = `${type} ${bits}`;
    if (!known.has(key)) known.set(key, rolesOf(tokenTypes[type], (name) => (bits >> tokenModifiers.indexOf(name) & 1) === 1 && tokenModifiers.includes(name), rust));
    const roles = known.get(key)!;
    if (!roles.length) continue;
    const from = toOffset(doc, { line, character });
    const to = toOffset(doc, { line, character: character + length });
    if (to > from) found.push({ from, to, roles });
  }
  return found;
}
