/** How a response body is shown. */

export type Kind = { type: "image"; mime: string } | { type: "json" | "text"; name: string } | { type: "binary" };

/** More text than this is not put on screen. */
export const SHOWN_TEXT = 2_000_000;

export const header = (headers: [string, string][], name: string) =>
  headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? "";

const IMAGE = /^image\/(png|jpeg|gif|webp|svg\+xml|avif|bmp|x-icon|vnd\.microsoft\.icon)$/;

const TEXT: [RegExp, string][] = [
  [/html/, "response.html"],
  [/xml/, "response.xml"],
  [/javascript|ecmascript/, "response.js"],
  [/css/, "response.css"],
  [/yaml/, "response.yaml"],
  [/markdown/, "response.md"],
  [/^text\/|x-www-form-urlencoded|graphql/, "response.txt"],
];

export function kindOf(contentType: string, body: Uint8Array): Kind {
  const mime = contentType.split(";")[0].trim().toLowerCase();
  if (IMAGE.test(mime)) return { type: "image", mime };
  if (/[/+]json$|\/x-ndjson$/.test(mime)) return { type: "json", name: "response.json" };
  const text = TEXT.find(([pattern]) => pattern.test(mime));
  if (text) return { type: "text", name: text[1] };
  // No type, or a general one: look at what arrived.
  if (body.subarray(0, 8000).includes(0)) return { type: "binary" };
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(body.subarray(0, 8000), { stream: true });
  } catch {
    return { type: "binary" };
  }
  return /^\s*[{[]/.test(new TextDecoder().decode(body.subarray(0, 100)))
    ? { type: "json", name: "response.json" }
    : { type: "text", name: "response.txt" };
}

export function decode(body: Uint8Array, contentType: string) {
  const charset = /charset\s*=\s*"?([\w:-]+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

/**
 * Indents JSON without reading it into values, so long numbers keep every digit.
 * Text that is not JSON comes back as it was.
 */
export function prettyJson(text: string) {
  try {
    JSON.parse(text);
  } catch {
    return text;
  }
  let out = "";
  let depth = 0;
  const line = () => `\n${"  ".repeat(depth)}`;
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  tokens.forEach((token, i) => {
    if (token === "{" || token === "[") {
      depth++;
      const next = tokens[i + 1];
      out += next === "}" || next === "]" ? token : token + line();
    } else if (token === "}" || token === "]") {
      depth--;
      const before = tokens[i - 1];
      out += before === "{" || before === "[" ? token : line() + token;
    } else if (token === ",") out += token + line();
    else if (token === ":") out += ": ";
    else out += token;
  });
  return out;
}

export function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1e6) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

export const duration = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`);
