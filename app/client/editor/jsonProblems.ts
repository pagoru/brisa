/** Errors and warnings of JSON files: syntax mistakes, comments and trailing commas where not allowed, duplicate keys. */
import { linter, type Diagnostic } from "@codemirror/lint";
import { parseTree, printParseErrorCode, visit, type ParseError } from "jsonc-parser";
import { setFile, type Problem } from "../problems/store";

export const isJson = (path: string) => /\.jsonc?$/i.test(path);

/** `.jsonc` and the config files whose tools accept comments and trailing commas. */
const lenient = (path: string) => /\.jsonc$/i.test(path) || /(^|\/)(tsconfig[^/]*|jsconfig|deno|brisa)\.json$/i.test(path);

const ERRORS: Record<string, string> = {
  InvalidSymbol: "Unexpected character",
  InvalidNumberFormat: "Invalid number",
  PropertyNameExpected: "Property name expected",
  ValueExpected: "Value expected",
  ColonExpected: "Colon expected",
  CommaExpected: "Comma expected",
  CloseBraceExpected: "Closing brace expected",
  CloseBracketExpected: "Closing bracket expected",
  EndOfFileExpected: "End of file expected",
  InvalidCommentToken: "Comment is not closed",
  UnexpectedEndOfComment: "Unexpected end of comment",
  UnexpectedEndOfString: "String is not closed",
  UnexpectedEndOfNumber: "Number is not finished",
  InvalidUnicode: "Invalid unicode escape",
  InvalidEscapeCharacter: "Invalid escape character",
  InvalidCharacter: "Invalid character in string",
};

/** Problems of the JSON text, with offsets; `line` and `column` are filled by the caller's text. */
export function jsonProblems(text: string, path: string): Problem[] {
  const found: { from: number; to: number; error: boolean; message: string }[] = [];
  const errors: ParseError[] = [];
  const ok = lenient(path);
  parseTree(text, errors, { allowTrailingComma: true, disallowComments: false });
  for (const e of errors) {
    const name = printParseErrorCode(e.error);
    const from = e.offset;
    const to = Math.max(e.offset + Math.max(e.length, 1), from + 1);
    if (!ok && name === "PropertyNameExpected" && text.slice(0, from).trimEnd().endsWith(",")) {
      found.push({ from, to, error: true, message: "Trailing comma is not allowed in JSON" });
    } else found.push({ from, to, error: true, message: ERRORS[name] ?? name });
  }
  // Trailing commas parse fine with the option on: find them and flag them where tools reject them.
  const stack: { keys: Set<string> }[] = [];
  let last = "";
  let lastAt = -1;
  visit(
    text,
    {
      onObjectBegin: () => void stack.push({ keys: new Set() }),
      onObjectEnd: () => {
        stack.pop();
        if (last === "," && !ok) found.push({ from: lastAt, to: lastAt + 1, error: true, message: "Trailing comma is not allowed in JSON" });
        last = "}";
      },
      onArrayEnd: () => {
        if (last === "," && !ok) found.push({ from: lastAt, to: lastAt + 1, error: true, message: "Trailing comma is not allowed in JSON" });
        last = "]";
      },
      onArrayBegin: () => void (last = "["),
      onSeparator: (character, offset) => {
        if (character === ",") {
          last = ",";
          lastAt = offset;
        } else last = ":";
      },
      onObjectProperty: (property, offset, length) => {
        const keys = stack[stack.length - 1]?.keys;
        if (keys?.has(property)) found.push({ from: offset, to: offset + length, error: false, message: `Duplicate key "${property}"` });
        keys?.add(property);
        last = "key";
      },
      onLiteralValue: () => void (last = "value"),
      onComment: (offset, length) => {
        if (!ok) found.push({ from: offset, to: offset + length, error: false, message: "Comments are not allowed in JSON" });
      },
    },
    { allowTrailingComma: true, disallowComments: false },
  );
  // One problem per spot: a trailing comma may be reported by both passes.
  const seen = new Set<string>();
  const unique = found.filter((p) => !seen.has(`${p.from}:${p.message}`) && !!seen.add(`${p.from}:${p.message}`));
  unique.sort((a, b) => a.from - b.from);
  return unique.map((p) => {
    const before = text.slice(0, p.from);
    const line = before.split("\n").length;
    return { ...p, line, column: p.from - (before.lastIndexOf("\n") + 1) };
  });
}

/** Marks the problems while editing, and reports them to the Problems card. */
export function jsonLint(root: string, path: string) {
  return linter(
    (view) => {
      const text = view.state.doc.toString();
      const problems = jsonProblems(text, path);
      setFile(root, path, problems);
      const end = text.length;
      return problems.map<Diagnostic>((p) => ({
        from: Math.min(p.from, end),
        to: Math.min(p.to, end),
        severity: p.error ? "error" : "warning",
        message: p.message,
      }));
    },
    { delay: 300 },
  );
}
