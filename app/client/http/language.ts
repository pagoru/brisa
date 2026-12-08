/** Colors for `.http` files: request lines, headers, variables, and JSON or XML bodies. */
import { LanguageSupport, StreamLanguage, type StringStream } from "@codemirror/language";
import { Tag, tags as t } from "@lezer/highlight";
import { COMMENT, DIRECTIVE, VARIABLE_LINE } from "./parse";

type State = { part: "start" | "url" | "headers" | "body" | "script"; kind: "json" | "xml" | "text"; value: boolean };

const start = (): State => ({ part: "start", kind: "text", value: false });

export const separatorTag = Tag.define();

/** One token of a line. Exported for tests. */
export function token(stream: StringStream, state: State): string | null {
  if (stream.sol()) {
    state.value = false;
    if (stream.match(/^###.*/)) {
      Object.assign(state, start());
      return "separator";
    }
    if (state.part === "url" && !stream.match(/^\s+[?&]/, false)) state.part = "headers";
    if (state.part !== "script" && stream.match(/^[<>]\s*\{%/, false)) state.part = "script";
  }
  if (state.part === "script") {
    if (stream.skipTo("%}")) {
      stream.pos += 2;
      state.part = "body";
    } else stream.skipToEnd();
    return "script";
  }
  if (stream.match(/^\{\{.*?\}\}/)) return "placeholder";

  if (state.part === "start") {
    if (stream.sol()) {
      if (stream.match(DIRECTIVE)) return "directive";
      if (stream.match(COMMENT)) {
        stream.skipToEnd();
        return "comment";
      }
      if (stream.match(VARIABLE_LINE, false)) {
        stream.match(/^@[\w.-]+/);
        state.value = true;
        return "placeholder";
      }
      if (stream.match(/^\s*$/)) return null;
      state.part = "url";
      if (stream.match(/^\s*[A-Z]+(?=\s)/)) return "method";
    }
    if (state.value) return rest(stream, "string");
  }
  if (state.part === "start" || state.part === "url") {
    if (stream.match(/^HTTP\/[\d.]+\s*$/)) return "version";
    if (stream.eatSpace()) return null;
    return rest(stream, "target");
  }
  if (state.part === "headers") {
    if (stream.sol()) {
      if (stream.match(/^\s*$/)) {
        state.part = "body";
        return null;
      }
      if (stream.match(COMMENT)) {
        stream.skipToEnd();
        return "comment";
      }
      const name = stream.match(/^[^:\s]+(?=\s*:)/) as RegExpMatchArray | null;
      if (name) return "field";
    }
    if (stream.eat(":")) {
      state.value = true;
      // The body's colors follow what the headers say it is.
      if (/^content-type\s*:/i.test(stream.string)) {
        state.kind = /json/i.test(stream.string) ? "json" : /xml|html/i.test(stream.string) ? "xml" : "text";
      }
      return "punctuation";
    }
    return rest(stream, "string");
  }

  if (stream.sol()) {
    if (stream.match(/^(<@?|>>!?|<>|>)\s+/)) return "directive";
    if (state.kind === "text" && stream.match(/^\s*[{[]\s*$/, false)) state.kind = "json";
  }
  if (state.kind === "json") {
    if (stream.eatSpace()) return null;
    if (stream.match(/^"(?:[^"\\{]|\\.|\{(?!\{))*"(?=\s*:)/)) return "key";
    // A string stops before a variable, so the variable keeps its own color.
    if (stream.match(/^"(?:[^"\\{]|\\.|\{(?!\{))*("|(?=\{\{)|$)/)) return "string";
    if (stream.match(/^-?\d+(\.\d+)?([eE][+-]?\d+)?/)) return "number";
    if (stream.match(/^(true|false)\b/)) return "bool";
    if (stream.match(/^null\b/)) return "null";
    if (stream.eat(",")) return "punctuation";
    stream.next();
    return null;
  }
  if (state.kind === "xml") {
    if (stream.match(/^<\/?[\w:.-]*|^\/?>/)) return "tag";
    if (stream.match(/^[\w:.-]+(?==)/)) return "field";
    if (stream.match(/^"[^"]*"/)) return "string";
    stream.next();
    return null;
  }
  return rest(stream, null);
}

/** The rest of the line, up to the next variable. */
function rest(stream: StringStream, name: string | null) {
  stream.next();
  while (!stream.eol() && !stream.match("{{", false)) stream.next();
  return name;
}

export const language = StreamLanguage.define<State>({
  name: "http",
  startState: start,
  blankLine: (state) => {
    if (state.part === "headers" || state.part === "url") state.part = "body";
  },
  token,
  tokenTable: {
    separator: separatorTag,
    method: t.keyword,
    version: t.comment,
    target: t.content,
    field: t.attributeName,
    punctuation: t.separator,
    string: t.string,
    key: t.propertyName,
    number: t.number,
    bool: t.bool,
    null: t.null,
    tag: t.tagName,
    // Not "variable" or "header", which CodeMirror already takes for other things.
    placeholder: t.annotation,
    directive: t.meta,
    comment: t.comment,
    script: t.comment,
  },
});

export const http = () => new LanguageSupport(language);
