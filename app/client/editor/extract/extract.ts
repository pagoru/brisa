/**
 * Extract Variable: gives an expression a name, over the syntax tree of the editor. What it cannot do
 * without changing what the code does is refused with a reason.
 */
import { ensureSyntaxTree, indentUnit } from "@codemirror/language";
import { EditorSelection, Text, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { luaTree } from "./lua";
import { suggest } from "./names";

export type Language = "js" | "rust" | "php" | "lua";
type Range = { from: number; to: number };

export const languageFor = (path: string): Language | undefined =>
  /\.([mc]?[tj]s|[tj]sx)$/.test(path) ? "js" : /\.rs$/.test(path) ? "rust" : /\.(php|phtml)$/.test(path) ? "php" : /\.lua$/.test(path) ? "lua" : undefined;

/** Where the declaration goes: before the statement `node`, or in braces put around it. */
type Anchor = { node: SyntaxNode; wrap?: "braces" | "return" | "value" };
export type Extraction = {
  node: SyntaxNode;
  /** The same expression where the new name can stand for it too, `node` included, in order. */
  all: SyntaxNode[];
};
export type Refusal = { error: string };

/** Where the new name goes, in what a change writes. */
const NAME = Symbol();
type Piece = string | typeof NAME;

const NOT_WHOLE = "Select a whole expression to extract it to a variable.";
const FUNCTION = /^(FunctionDeclaration|FunctionExpression|MethodDeclaration|FunctionItem|FunctionDefinition|FunctionStatement|ClosureExpression|ArrowFunction)$/;
const LOOP = /^(While|Do|For|Foreach|Repeat)Statement$|^(While|For|Loop)Expression$/;
const EXPRESSION =
  /Expression$|^(VariableName|Identifier|Number|Integer|Float|String|TemplateString|RawString|HeredocString|Char|BooleanLiteral|Boolean|RegExp|JSXElement|null|nil|ScopedIdentifier|UnsafeBlock)$/;
const NEVER = /^(Assignment|Update|Break|Return|Continue|Throw|Include|While|For|Loop|Sequence)Expression$/;
const PLAIN = /^(VariableName|Identifier|ScopedIdentifier|BooleanLiteral|Boolean|null|nil)$/;

const WORD = /[\p{L}\p{N}_$]/u;
/** Methods of Rust that only read what they are called on. */
const READS =
  /^(iter|chars|bytes|lines|keys|values|len|is_\w+|has_\w+|get|first|last|contains\w*|starts_with|ends_with|split(?!_off)\w*|trim\w*|clone|cloned|copied|to_\w+|as_(?!mut|deref_mut)\w+|borrow|lock|eq|ne|cmp|partial_cmp|join|concat|windows|chunks|display|exists|parent|file_name|extension|parse|repeat|replace\w*|abs|pow|sqrt|floor|ceil|round|load)$/;
/** Methods that change the value they are called on, such as a new iterator. */
const CHANGES =
  /^(next\w*|nth\w*|peek\w*|any|all|find\w*|position|rposition|try_\w+|by_ref|push\w*|pop\w*|insert\w*|remove\w*|extend\w*|append|clear|sort\w*|split_off|retain\w*|drain|truncate|dedup\w*|entry|read\w*|write\w*|flush|seek|arg|args|env|envs|current_dir|stdin|stdout|stderr|spawn|output|status)$|_mut$/;

const children = (node: SyntaxNode) => {
  const all: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) all.push(child);
  return all;
};
const same = (a: Range | null, b: Range | null) => a?.from === b?.from && a?.to === b?.to;
const isFirst = (node: SyntaxNode) => !!node.parent && same(node.parent.firstChild, node) && node.parent.firstChild!.name === node.name;
const isFunction = (node: SyntaxNode) => FUNCTION.test(node.name) || (node.name === "Property" && !!node.getChild("ParamList"));
const isStatement = (node: SyntaxNode) => /(Statement|Declaration)$/.test(node.name);
const inside = (range: Range, outer: Range) => range.from >= outer.from && range.to <= outer.to;

export class Extractor {
  private constructor(private state: EditorState, private language: Language, private tree: Tree) {}

  static of(state: EditorState, language: Language): Extractor | Refusal {
    const tree = language === "lua" ? luaTree(state.doc.toString()) : ensureSyntaxTree(state, state.doc.length, 500);
    return tree ? new Extractor(state, language, tree) : { error: "The file has a syntax error, so nothing can be extracted." };
  }

  private text = ({ from, to }: Range) => this.state.doc.sliceString(from, to);

  /** The expression that is exactly `range`, or why it cannot be extracted. */
  at(range: Range): Extraction | Refusal {
    const picked = this.text(range);
    const from = range.from + picked.length - picked.trimStart().length;
    const to = range.to - (picked.length - picked.trimEnd().length);
    let refusal = NOT_WHOLE;
    if (from < to) {
      for (let node: SyntaxNode | null = this.tree.resolveInner(from, 1); node && node.from >= from && node.to <= to; node = node.parent) {
        if (node.from !== from || node.to !== to || !EXPRESSION.test(node.name)) continue;
        const found = this.extraction(node);
        if (!("error" in found)) return found;
        refusal = found.error;
      }
    }
    return { error: refusal };
  }

  /** The expressions around a position, from the smallest. */
  around(pos: number): Extraction[] {
    const found: Extraction[] = [];
    for (const side of [1, -1] as const) {
      for (let node: SyntaxNode | null = this.tree.resolveInner(pos, side); node?.parent; node = node.parent) {
        if (EXPRESSION.test(node.name) && !PLAIN.test(node.name)) {
          const one = this.extraction(node);
          if (!("error" in one) && !found.some((it) => same(it.node, one.node))) found.push(one);
        }
        if (this.holds(node.parent, node)) break;
      }
    }
    return found.sort((a, b) => a.node.to - a.node.from - (b.node.to - b.node.from));
  }

  private extraction(node: SyntaxNode): Extraction | Refusal {
    const refused = this.refused(node);
    if (refused) return { error: refused };
    const uses = this.uses(node);
    const scope = this.scope(node);
    const writes = this.writes(scope, uses);
    const anchor = this.anchor([node], writes);
    if ("error" in anchor) return anchor;

    const twins: SyntaxNode[] = [];
    const text = this.text(node);
    const boundary = this.boundary(node, uses);
    scope.cursor().iterate((ref) => {
      if (ref.name !== node.name || ref.to - ref.from !== text.length || ref.from === node.from || this.text(ref) !== text) return;
      const twin = ref.node;
      if (this.refused(twin) || !same(this.boundary(twin, uses), boundary) || this.hoisted(twin, node) || this.borrows(twin) !== this.borrows(node)) return;
      twins.push(twin);
    });
    // The nearest ones first: one that cannot join does not keep the others out.
    let all = [node];
    for (const twin of twins.sort((a, b) => Math.abs(a.from - node.from) - Math.abs(b.from - node.from)).slice(0, 200)) {
      const more = [...all, twin].sort((a, b) => a.from - b.from);
      if (!("error" in this.anchor(more, writes))) all = more;
    }
    return { node, all };
  }

  /** Whether `twin` is in a function that can be called above its own place, before the new variable has a value. */
  private hoisted(twin: SyntaxNode, node: SyntaxNode) {
    for (let it = twin.parent; it; it = it.parent) if (it.name === "FunctionDeclaration" && !inside(node, it)) return true;
    return false;
  }

  /** In Rust, whether a method or field is read from a place: taking the place out would move it. */
  private borrows(node: SyntaxNode) {
    return this.language === "rust" && /^((Field|Index)Expression|Identifier)$/.test(node.name) && node.parent!.name === "FieldExpression" && isFirst(node);
  }

  /** Why a node that looks like an expression is not one that can have a name. */
  private refused(node: SyntaxNode): string | undefined {
    const { parent } = node;
    if (!parent || NEVER.test(node.name)) return NOT_WHOLE;
    let broken = false;
    node.cursor().iterate((ref) => {
      if (ref.type.isError) broken = true;
    });
    if (broken) return "The expression has a syntax error.";
    // The condition with its parentheses.
    if (node.name === "ParenthesizedExpression" && /^(If|While|Do|Switch)Statement$|^MatchExpression$/.test(parent.name)) return NOT_WHOLE;
    if (this.language === "js" && /Type$|^Type/.test(parent.name)) return "A type cannot be a variable.";
    if (/^(String|HeredocString|ImportDeclaration|ExportDeclaration|ClassMemberName)$/.test(parent.name) && (parent.name !== "ExportDeclaration" || node.name === "String")) return NOT_WHOLE;
    // `(a.b)()` also calls it on `a`.
    let outer = node;
    while (outer.parent!.name === "ParenthesizedExpression") outer = outer.parent!;
    if (/^(CallExpression|NewExpression|TaggedTemplateExpression|InstantiationExpression|GenericFunction)$/.test(outer.parent!.name)) {
      const callee = outer.parent!.name === "NewExpression" ? outer.parent!.firstChild?.nextSibling : outer.parent!.firstChild;
      if (same(callee ?? null, outer) && this.unwrapped(node) && /^(Member|Field|Instantiation|Scoped)Expression$|^(VariableName|Identifier|ScopedIdentifier|GenericFunction)$/.test(this.unwrapped(node)!.name)) {
        return "What is called keeps its place: select the whole call.";
      }
    }
    if (parent.name === "Property" && isFirst(node)) return NOT_WHOLE;
    // `"use strict"` is not a value.
    if (this.language === "js" && node.name === "String" && parent.name === "ExpressionStatement") return NOT_WHOLE;
    if (isFirst(node) && /^(Member|Call|Subscript)Expression$/.test(parent.name)) {
      for (let part: SyntaxNode | null = node; part; part = part.firstChild) {
        if (part.getChild("?.") || part.getChild("?->")) return "Part of an optional chain cannot be taken out of it: select the whole chain.";
      }
    }
    for (let it: SyntaxNode = node; it.parent && !isStatement(it); it = it.parent) if (this.isTarget(it)) return "What is written to cannot be a variable.";
    if (this.language === "php" && parent.name === "ArgList" && /^(isset|empty|unset)$/i.test(this.text(parent.parent!.firstChild!))) return NOT_WHOLE;
    if (this.language === "rust" && this.mayChange(node)) return "The call after it may change it: select the whole call.";
    if (this.language === "rust" && parent.name === "ExpressionStatement" && !parent.getChild(";") && parent.nextSibling?.name !== "}") return NOT_WHOLE;
  }

  /** Whether a node is what an assignment, `++`, `delete` or `&mut` changes. */
  private isTarget(node: SyntaxNode) {
    const { parent } = node;
    if (!parent) return false;
    if (/^(Assignment|Update)Expression$/.test(parent.name)) return isFirst(node) || parent.name === "UpdateExpression" && !isFirst(node) && /^(\+\+|--)$/.test(this.text(parent.firstChild!));
    if (parent.name === "Targets") return true;
    // What a loop gives a value to on each turn.
    if (/^For(Of|In)Spec$/.test(parent.name)) return node.from < (parent.getChild("of") ?? parent.getChild("in"))!.from;
    if (parent.name === "ForSpec" && parent.getChild("as")) return node.from > parent.getChild("as")!.from;
    if (/^(Postfix|Unary)Expression$/.test(parent.name)) return /^(\+\+|--|delete)$/.test(this.text(parent.name === "PostfixExpression" ? parent.lastChild! : parent.firstChild!));
    return parent.name === "ReferenceExpression" && !!parent.getChild("mut");
  }

  /** In Rust, whether a method called on a node may need it to be `mut`, which the name would not be. */
  private mayChange(node: SyntaxNode) {
    const place = /^(Identifier|self|FieldExpression|IndexExpression)$/.test(node.name);
    let owner = node;
    while (owner.parent && isFirst(owner) && /^(Field|Index|Parenthesized|Try)Expression$/.test(owner.parent.name) && owner.parent.parent?.name !== "CallExpression") owner = owner.parent;
    const field = owner.parent;
    if (field?.name !== "FieldExpression" || !same(field.firstChild, owner) || field.parent?.name !== "CallExpression" || !same(field.parent.firstChild, field)) return false;
    const method = this.text(field.lastChild!);
    return place ? !READS.test(method) : CHANGES.test(method);
  }

  /** What is in the parentheses. */
  private unwrapped(node: SyntaxNode) {
    while (node.name === "ParenthesizedExpression" && node.firstChild?.nextSibling) node = node.firstChild.nextSibling;
    return node;
  }

  /** The names an expression reads. */
  private uses(node: SyntaxNode) {
    const names = new Set<string>();
    node.cursor().iterate((ref) => {
      if (/^(VariableName|Identifier|this|self|super|await|yield)$/.test(ref.name)) names.add(this.text(ref));
      // It leaves the function, as `await` stops it.
      if (ref.name === "TryExpression" || ref.name === "...") names.add("await");
    });
    return names;
  }

  /** The function that an expression has to stay in, for what it reads. */
  private boundary(node: SyntaxNode, uses: Set<string>) {
    const any = uses.has("await") || uses.has("yield");
    for (let it = node.parent; it; it = it.parent) {
      if (!isFunction(it)) continue;
      if (any || it.name === "FunctionItem" || this.language === "php") return it;
      if (it.name !== "ArrowFunction" && (uses.has("this") || uses.has("super") || uses.has("arguments"))) return it;
    }
    return null;
  }

  /** Where the same expression is looked for: the function around, or the file. */
  private scope(node: SyntaxNode) {
    let it = node;
    while (it.parent && !(isFunction(it) && it.getChild("Block") && !same(it, node))) it = it.parent;
    return it;
  }

  /** Where the names in `uses` get a value. */
  private writes(scope: SyntaxNode, uses: Set<string>) {
    const found: number[] = [];
    scope.cursor().iterate((ref) => {
      const defines = ref.name === "VariableDefinition" || ref.name === "BoundIdentifier";
      if (!defines && ref.name !== "VariableName" && ref.name !== "Identifier" || !uses.has(this.text(ref))) return;
      const holds = /^(LetDeclaration|LocalStatement)$/;
      if (defines) {
        let owner: SyntaxNode | null = ref.node.parent;
        while (owner && !holds.test(owner.name) && !isStatement(owner) && !isFunction(owner) && owner.name !== "Block") owner = owner.parent;
        // The value is worked out before the name exists.
        return void found.push(owner && holds.test(owner.name) ? this.valueEnd(owner) : ref.from);
      }
      const { parent } = ref.node;
      if (/^(Parameter|PropertyParameter|VariadicParameter|CatchDeclarator|GlobalDeclaration|VariableDeclarator)$/.test(parent?.name ?? "")) return void found.push(ref.from);
      for (let it: SyntaxNode | null = ref.node; it?.parent && !isStatement(it); it = it.parent) {
        if (this.isTarget(it)) return void found.push(it.parent.name === "Targets" ? it.parent.parent!.to : it.parent.to);
        if (it.parent.name === "ForSpec" && it.parent.getChild("as") && it.from > it.parent.getChild("as")!.from) return void found.push(ref.from);
      }
    });
    return found;
  }

  private valueEnd(declaration: SyntaxNode) {
    return declaration.getChild("else")?.from ?? declaration.to;
  }

  /** Whether `parent` is a list of statements with `node` as one of them. */
  private holds(parent: SyntaxNode, node: SyntaxNode) {
    if (/^(Script|Block|ColonBlock|Template)$/.test(parent.name)) return !/^(Case|Default)Statement$/.test(node.name);
    return (parent.name === "SwitchBody" && !/^(Case|Default)Label$/.test(node.name)) || (/^(Case|Default)Statement$/.test(parent.name) && isStatement(node));
  }

  private anchor(nodes: SyntaxNode[], writes: number[]): Anchor | Refusal {
    const anchor = this.place(nodes);
    if ("error" in anchor) return anchor;
    const { from } = anchor.node;
    // In a loop, what comes later also comes before.
    let to = nodes.at(-1)!.from;
    for (const node of nodes) {
      for (let it = node.parent; it && it.from >= from && !same(it, anchor.node.parent); it = it.parent) if (LOOP.test(it.name) && it.from >= from) to = Math.max(to, it.to);
    }
    if (writes.some((at) => at >= from && at < to)) return { error: "The expression uses a name that gets its value in the same statement." };
    return anchor;
  }

  /** The nearest place before the first of `nodes` that all of them can see. */
  private place(nodes: SyntaxNode[]): Anchor | Refusal {
    const span = { from: nodes[0].from, to: Math.max(...nodes.map((it) => it.to)) };
    for (let node = nodes[0]; node.parent; node = node.parent) {
      const { parent } = node;
      const refused = this.barrier(parent, node);
      if (refused) return { error: refused };
      if (this.holds(parent, node)) {
        if (inside(span, parent) && !this.otherCase(parent, node, span)) return this.reaches(nodes, node) ?? { node };
        continue;
      }
      const wrap = this.wrap(parent, node);
      if (wrap && inside(span, node)) return this.reaches(nodes, node) ?? { node, wrap };
    }
    return { error: "There is no place for a variable here." };
  }

  /** Why one of `nodes` cannot use a name declared at `place`: it may be worked out more than once, or somewhere else. */
  private reaches(nodes: SyntaxNode[], place: SyntaxNode): Refusal | undefined {
    for (const start of nodes) {
      for (let node = start; node.parent && !same(node.parent, place.parent); node = node.parent) {
        const error = this.barrier(node.parent, node);
        if (error) return { error };
      }
    }
  }

  /** The cases of a `switch` are one list in JavaScript, but a declaration in one does not run for the others. */
  private otherCase(parent: SyntaxNode, first: SyntaxNode, span: Range) {
    return parent.name === "SwitchBody" && children(parent).some((it) => /^(Case|Default)Label$/.test(it.name) && it.from > first.from && it.from < span.to);
  }

  /** What a declaration cannot be taken out of. */
  private barrier(parent: SyntaxNode, node: SyntaxNode): string | undefined {
    const { name } = parent;
    if (/^(ParamList|ClassBody|DeclarationList|EnumBody|Decorator|Attributes?|ConstDeclaration|PropertyDeclaration|FunctionStaticDeclaration|ConstItem|StaticItem|Guard|SourceFile|MacroInvocation|CaseLabel)$|Pattern$/.test(name)) {
      return "There is no place for a variable here.";
    }
    if (name === "ArrowFunction" && this.language === "php") return "An arrow function in PHP has no room for a variable.";
    if (/^(While|Do|Repeat)Statement$|^WhileExpression$/.test(name) && node.name !== "Block" && node.name !== "ColonBlock" && !isStatement(node)) {
      return "The condition of a loop is worked out on each turn, so it cannot be taken out.";
    }
    if (name === "IfStatement" && !/Block$/.test(node.name) && !isStatement(node) && (parent.getChild("elseif")?.from ?? Infinity) < node.from) {
      return "This condition is only worked out when the ones before are false, so it cannot be taken out.";
    }
    if (name === "CaseStatement" && !isStatement(node)) return "There is no place for a variable here.";
    if (name === "ForSpec") {
      const end = Math.min(parent.getChild(";")?.from ?? Infinity, parent.getChild("VariableDeclaration")?.to ?? Infinity);
      if (node.from >= end) return "This part of a loop is worked out on each turn, so it cannot be taken out.";
    }
    if (name === "Template" && /<\?=$/.test(this.text(node.prevSibling ?? { from: 0, to: 0 }))) return "There is no place for a variable in <?= ?>.";
  }

  private wrap(parent: SyntaxNode, node: SyntaxNode): Anchor["wrap"] {
    if (node.name === "Block") return;
    const after = (token: string) => (parent.getChild(token)?.from ?? Infinity) < node.from;
    if (this.language === "rust") {
      if (parent.name === "ClosureExpression" && node.name !== "ParamList" || parent.name === "MatchArm" && after("=>")) return "value";
      return parent.name === "IfExpression" && node.name === "IfExpression" ? "value" : undefined;
    }
    if (parent.name === "ArrowFunction" && after("Arrow")) return "return";
    if (this.language !== "lua" && /^(If|While|Do|For|Foreach)Statement$/.test(parent.name) && isStatement(node)) return "braces";
  }

  /** Whether the file ends its statements with `;`, where that can be left out. */
  private semicolon() {
    if (this.language === "lua") return "";
    if (this.language !== "js") return ";";
    const text = this.state.doc.toString();
    return /;[ \t]*(\/\/.*)?$/m.test(text) || !/\n/.test(text.trim()) ? ";" : "";
  }

  private indentAt(pos: number) {
    return /^[ \t]*/.exec(this.state.doc.lineAt(pos).text)![0];
  }

  /** Whether the lines of a node can move: the ones of a text cannot. */
  private movable(node: SyntaxNode) {
    let fixed = false;
    node.cursor().iterate((ref) => {
      if (/^(String|TemplateString|RawString|HeredocString|JSXAttributeValue|BlockComment)$/.test(ref.name) && this.text(ref).includes("\n")) fixed = true;
    });
    return !fixed;
  }

  private taken() {
    const names = new Set<string>();
    this.tree.iterate({
      enter: (ref) => {
        if (!/^(VariableName|VariableDefinition|Identifier|BoundIdentifier|TypeDefinition)$/.test(ref.name)) return;
        // In JavaScript the `$` is part of the name.
        names.add(this.language === "php" ? this.text(ref).replace(/^\$/, "") : this.text(ref));
      },
    });
    return names;
  }

  /** The change that names `node` in all of `nodes`, with the name selected in each place. */
  apply({ node }: Extraction, nodes: SyntaxNode[]): TransactionSpec {
    const anchor = this.place(nodes);
    if ("error" in anchor) throw new Error(anchor.error);
    const { doc } = this.state;
    const unit = this.state.facet(indentUnit);
    const name = suggest(node, this.language, this.text, this.taken());
    const sigil = this.language === "php" ? "$" : "";
    const keyword = { js: "const ", rust: "let ", php: "", lua: "local " }[this.language];
    const semicolon = this.semicolon();
    const edits: (Range & { insert: Piece[] })[] = [];

    const line = doc.lineAt(anchor.node.from);
    const before = line.text.slice(0, anchor.node.from - line.from);
    const outer = this.indentAt(anchor.wrap ? this.previous(anchor.node) : anchor.node.from);
    const indent = anchor.wrap ? outer + unit : outer;

    let from = node.from, to = node.to;
    if (node.name === "ParenthesizedExpression" && node.firstChild!.nextSibling!.name !== "SequenceExpression" && this.language !== "lua" && children(node).length === 3) {
      from = node.firstChild!.to;
      to = node.lastChild!.from;
    }
    const own = this.indentAt(node.from);
    let value = this.text({ from, to }).trim();
    if (this.movable(node)) value = value.split("\n").map((row, i) => (i && row.startsWith(own) ? indent + row.slice(own.length) : row)).join("\n");
    if (this.borrows(node)) value = `&${value}`;

    // A statement that is only the expression becomes the declaration.
    const first = nodes[0];
    const whole = first.parent!.name === "ExpressionStatement" && same(first.parent, anchor.node) && (this.language !== "rust" || !!first.parent!.getChild(";"));
    // Without a `;` a line that starts like this would go on with the value.
    const stop = this.language === "js" && !whole && anchor.wrap !== "return" && /^[(\[`+\-/]/.test(doc.sliceString(anchor.node.from, anchor.node.from + 1)) ? ";" : semicolon;
    const declared: Piece[] = [`${keyword}${sigil}`, NAME, " = "];
    const declaration: Piece[] = whole ? [] : [...declared, value + stop];

    if (anchor.wrap) {
      const body = anchor.node;
      const start = this.previous(body);
      const comment = /Comment$/.test(body.prevSibling?.name ?? "");
      const back = anchor.wrap === "return" ? "return " : "";
      const rest = whole ? [] : ["\n" + indent];
      edits.push({ from: comment ? body.from : start, to: body.from, insert: [`${comment ? "" : " "}{\n${indent}`, ...declaration, ...rest, back] });
      if (this.movable(body)) {
        for (let n = doc.lineAt(body.from).number + 1; n <= doc.lineAt(body.to).number; n++) {
          const { from: at, text } = doc.line(n);
          if (text.trim() && !nodes.some((it) => at > it.from && at < it.to)) edits.push({ from: at, to: at, insert: [unit] });
        }
      }
    } else if (!whole) {
      const inline = before.trim() !== "";
      const end = inline && this.language === "js" ? ";" : stop;
      edits.push({ from: anchor.node.from, to: anchor.node.from, insert: [...declared, value + end, inline ? " " : `\n${indent}`] });
    }
    for (const it of nodes) {
      if (whole && it === first) edits.push({ from: it.from, to: it.from, insert: declared });
      else {
        const braces = it.name === "JSXElement" && it.parent!.name === "JSXElement";
        // `print "a"` calls it without parentheses, which a name needs.
        const call = this.language === "lua" && it.parent!.name === "ArgList" && !it.parent!.getChild("(");
        const [open, close] = braces ? ["{", "}"] : call ? ["(", ")"] : ["", ""];
        // Quotes and parentheses can touch a word, as in `return"a"`.
        const bare = !open && !sigil;
        const before = bare && WORD.test(doc.sliceString(it.from - 1, it.from)) ? " " : "";
        const after = !close && WORD.test(doc.sliceString(it.to, it.to + 1)) ? " " : "";
        edits.push({ from: it.from, to: it.to, insert: [`${before}${open}${sigil}`, NAME, `${close}${after}`] });
      }
    }
    if (anchor.wrap) edits.push({ from: anchor.node.to, to: anchor.node.to, insert: [`${anchor.wrap === "return" ? semicolon : ""}\n${outer}}`] });

    edits.sort((a, b) => a.from - b.from);
    const places: number[] = [];
    let moved = 0;
    const changes = edits.map((edit) => {
      let insert = "";
      for (const part of edit.insert) {
        if (typeof part === "string") insert += part;
        else {
          places.push(edit.from + moved + insert.length);
          insert += name;
        }
      }
      moved += insert.length - (edit.to - edit.from);
      return { from: edit.from, to: edit.to, insert: Text.of(insert.split("\n")) };
    });
    return {
      changes,
      selection: EditorSelection.create(places.map((at) => EditorSelection.range(at, at + name.length)), 0),
      scrollIntoView: true,
      userEvent: "input.extract",
    };
  }

  /** Where what comes before a node ends. */
  private previous(node: SyntaxNode) {
    return node.prevSibling?.to ?? node.from;
  }

  label = (node: SyntaxNode) => {
    const text = this.text(node).replace(/\s+/g, " ");
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  };
}
