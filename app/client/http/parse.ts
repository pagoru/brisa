/** Reads `.http` and `.rest` files, as written for JetBrains' HTTP Client and VS Code's REST Client. */

export type Parsed = {
  /** The `###` line's text. */
  title: string;
  /** From `# @name`. */
  name: string;
  /** Lines of the block, from 1. `line` is the request line. */
  start: number;
  line: number;
  end: number;
  method: string;
  url: string;
  headers: [string, string][];
  body: string[];
  noRedirect: boolean;
  noLog: boolean;
};

export type HttpFile = { requests: Parsed[]; variables: Record<string, string> };

export const isHttpFile = (path: string) => /\.(http|rest)$/i.test(path);

export const VARIABLE_LINE = /^@([\w.-]+)\s*=\s*(.*)$/;
export const DIRECTIVE = /^\s*(?:#|\/\/)\s*@([\w-]+)(?:\s*=\s*|\s+)?(.*)$/;
export const COMMENT = /^\s*(#|\/\/)/;
export const REQUEST_LINE = /^(?:([A-Z]+)\s+)?(.+?)(?:\s+HTTP\/[\d.]+)?\s*$/;

export function parseHttp(text: string): HttpFile {
  const lines = text.split(/\r?\n/);
  const requests: Parsed[] = [];
  const variables: Record<string, string> = {};
  let start = 0;
  let title = "";

  const block = (end: number) => {
    const request: Parsed = {
      title, name: "", start: start + 1, line: 0, end, method: "GET", url: "", headers: [], body: [], noRedirect: false, noLog: false,
    };
    let i = start;
    // Before the request line: comments, directives, variables and pre-request scripts.
    for (; i < end; i++) {
      const line = lines[i];
      const directive = DIRECTIVE.exec(line);
      if (directive) {
        const [, key, value] = directive;
        if (key === "name") request.name = value.trim();
        if (key === "no-redirect") request.noRedirect = true;
        if (key === "no-log") request.noLog = true;
        continue;
      }
      const variable = VARIABLE_LINE.exec(line);
      if (variable) variables[variable[1]] = variable[2].trim();
      else if (/^\s*<\s*\{%/.test(line)) while (i < end - 1 && !lines[i].includes("%}")) i++;
      else if (line.trim() && !COMMENT.test(line) && !line.startsWith("###")) break;
    }
    if (i >= end) return;
    request.line = i + 1;
    let target = lines[i].trim();
    // A long query may go on, one parameter per indented line.
    for (i++; i < end && /^\s+[?&]/.test(lines[i]); i++) target += lines[i].trim();
    const [, method, url] = REQUEST_LINE.exec(target.replace(/\s+HTTP\/[\d.]+(?=[?&])/, ""))!;
    request.method = method ?? "GET";
    request.url = url;
    for (; i < end && lines[i].trim(); i++) {
      if (COMMENT.test(lines[i])) continue;
      const colon = lines[i].indexOf(":");
      if (colon < 1) break;
      request.headers.push([lines[i].slice(0, colon).trim(), lines[i].slice(colon + 1).trim()]);
    }
    if (i < end && !lines[i].trim()) i++;
    request.body = body(lines.slice(i, end));
    requests.push(request);
  };

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("###")) continue;
    block(i);
    start = i;
    title = lines[i].slice(3).trim();
  }
  block(lines.length);
  return { requests, variables };
}

/** The body without response handlers (`> {% %}`), saved responses (`>> file`) and trailing blank lines. */
function body(lines: string[]) {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^>\s*\{%/.test(lines[i])) {
      while (i < lines.length - 1 && !lines[i].includes("%}")) i++;
    } else if (!/^(>>!?|<>|>)\s+\S/.test(lines[i])) out.push(lines[i]);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  while (out.length && !out[0].trim()) out.shift();
  return out;
}

/** The request whose block holds a line (from 1). */
export const requestAt = (file: HttpFile, line: number) => file.requests.find((r) => line >= r.start && line <= r.end);
