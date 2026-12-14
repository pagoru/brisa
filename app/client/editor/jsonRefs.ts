/** What a string in a JSON file points at: a dependency's package, or the schema file. */
import type { Text } from "@codemirror/state";
import type { Reference } from "./references";

const PAIR = /"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const BLOCK = /"((?:dev|peer|optional|bundled)?[dD]ependencies|resolutions|overrides)"\s*:\s*\{\s*$/;

/** Whether a line sits inside a dependencies object, looking up for its opening line. */
function inDependencies(doc: Text, number: number) {
  for (let n = number - 1; n >= 1 && number - n < 500; n--) {
    const text = doc.line(n).text;
    if (BLOCK.test(text)) return true;
    // Another object opening or closing at a lower level means this is not it.
    if (/^\s{0,}[}\]]/.test(text) && !/^\s*"/.test(text)) return false;
    if (/"\s*:\s*[{[]\s*$/.test(text)) return false;
  }
  return false;
}

/** The name or version at an offset of a dependencies entry, or the value of `$schema`. */
export function jsonReference(doc: Text, offset: number): Reference | undefined {
  const line = doc.lineAt(offset);
  const at = offset - line.from;
  for (const match of line.text.matchAll(PAIR)) {
    const key = match[1];
    const start = match.index;
    const keyFrom = start + 1;
    const keyTo = keyFrom + key.length;
    const valueFrom = start + match[0].lastIndexOf(`"${match[2]}"`) + 1;
    const valueTo = valueFrom + match[2].length;
    if (at < keyFrom || at > valueTo) continue;
    if (key === "$schema") {
      return at >= valueFrom && !/^[a-z][\w+.-]*:/i.test(match[2]) ? { from: valueFrom, to: valueTo, spec: match[2] } : undefined;
    }
    if (!inDependencies(doc, line.number) || !/^(@[\w.-]+\/)?[\w.-]+$/.test(key)) return;
    const from = at <= keyTo ? keyFrom : valueFrom;
    const to = at <= keyTo ? keyTo : valueTo;
    if (at < from || at > to) return;
    return { from, to, spec: `${key}/package.json` };
  }
}
