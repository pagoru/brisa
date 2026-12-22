/**
 * What names are in PHP beyond their place, which is all the grammar's tags tell: a parameter where it is used,
 * a trait, an interface or an enum of this file, static members. No types and no other files.
 */
import type { syntaxTree } from "@codemirror/language";
import type { Extra, Kind } from "../schemes/scheme";

type Tree = ReturnType<typeof syntaxTree>;
type Node = ReturnType<Tree["resolve"]>;
/** `roles` goes from the widest to the narrowest. */
export type Named = { from: number; to: number; roles: (Kind | Extra)[] };

const DECLARES: Record<string, Extra[]> = { InterfaceDeclaration: ["interface"], TraitDeclaration: ["interface", "trait"], EnumDeclaration: ["enum"], ClassDeclaration: [] };
const FUNCTIONS = new Set(["FunctionDefinition", "MethodDeclaration", "FunctionExpression", "ArrowFunction"]);
const CLASS_PLACES = new Set(["NewExpression", "ScopedExpression", "BaseClause", "NamedType", "CatchDeclarator"]);
const PRIMITIVES = new Set("array bool callable false float int iterable mixed never null object string true void".split(" "));
const KEYWORDS = new Set(["self", "static", "parent"]);

export function phpNames(tree: Tree, slice: (from: number, to: number) => string): Named[] {
  const found: Named[] = [];
  /** Types declared here, and the uses of any, which may come first. */
  const declared = new Map<string, Extra[]>();
  const types: { node: Node; name: string }[] = [];
  const members: { node: Node; of: string }[] = [];
  /** The parameters of each function around. An arrow function also sees those outside. */
  const scopes: { names: Set<string>; open: boolean }[] = [];
  const add = ({ from, to }: { from: number; to: number }, roles: Named["roles"]) => void (roles.length && found.push({ from, to, roles }));
  const isParameter = (name: string) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i].names.has(name)) return true;
      if (!scopes[i].open) return false;
    }
    return false;
  };

  tree.iterate({
    enter: (ref) => {
      if (FUNCTIONS.has(ref.name)) return void scopes.push({ names: new Set(), open: ref.name === "ArrowFunction" });
      if (ref.name !== "Name" && ref.name !== "VariableName") return;
      const node = ref.node;
      const parent = node.parent!;
      const text = slice(ref.from, ref.to);

      if (ref.name === "VariableName") {
        if (/Parameter$/.test(parent.name)) scopes.at(-1)?.names.add(text);
        else if (parent.name === "ClassMemberName") add(ref, ["staticField"]);
        else if (parent.name === "VariableDeclarator" && parent.parent?.name === "PropertyDeclaration") add(ref, parent.parent.getChild("static") ? ["staticField"] : []);
        else if (isParameter(text)) add(ref, ["parameter"]);
        return;
      }

      if (parent.name in DECLARES) {
        const roles = parent.getChild("abstract") ? ["abstractClass" as const] : DECLARES[parent.name];
        declared.set(text, roles);
        return add(ref, ["className", ...roles]);
      }
      if (parent.name === "EnumCase") return add(ref, ["staticField", "enumMember"]);
      if (parent.name === "MethodDeclaration") return add(ref, parent.getChild("static") ? ["method", "staticMethod"] : ["method"]);
      if (parent.name === "MemberExpression") return add(ref, parent.parent?.name === "CallExpression" && parent.nextSibling?.name === "ArgList" ? ["method"] : []);
      if (parent.name === "ClassMemberName") {
        if (parent.parent?.parent?.name === "CallExpression" && parent.parent.nextSibling?.name === "ArgList") return add(ref, ["method", "staticMethod"]);
        const of = parent.parent?.firstChild;
        return void (of?.name === "Name" && members.push({ node, of: slice(of.from, of.to) }));
      }
      // `App\Shape` is what comes last, in the place of the whole.
      const whole = parent.name === "QualifiedName" ? parent : node;
      if (whole !== node && node.nextSibling) return;
      const place = whole.parent!;
      if (place.name === "UseDeclaration" && place.parent?.name === "DeclarationList") add(ref, ["className", "interface", "trait"]);
      else if (place.name === "ClassInterfaceClause" || (place.name === "BaseClause" && place.parent?.name === "InterfaceDeclaration")) add(ref, ["className", "interface"]);
      else if (KEYWORDS.has(text.toLowerCase()) && CLASS_PLACES.has(place.name)) add(ref, ["keyword"]);
      else if (place.name === "NamedType" && PRIMITIVES.has(text.toLowerCase())) add(ref, ["keyword", "primitive"]);
      else if (place.name === "BinaryExpression" && whole.prevSibling && slice(whole.prevSibling.from, whole.prevSibling.to).toLowerCase() === "instanceof") {
        add(ref, ["className", ...(declared.get(text) ?? [])]);
      } else if (CLASS_PLACES.has(place.name)) types.push({ node, name: text });
    },
    leave: (ref) => {
      if (FUNCTIONS.has(ref.name)) scopes.pop();
    },
  });

  for (const { node, name } of types) if (declared.get(name)?.length) add(node, ["className", ...declared.get(name)!]);
  for (const { node, of } of members) if (declared.get(of)?.includes("enum")) add(node, ["staticField", "enumMember"]);
  return found.sort((a, b) => a.from - b.from);
}
