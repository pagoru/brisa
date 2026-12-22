/** Samples that show the editor and terminal settings as they change. */
import { fontStack } from "./apply";
import type { CSSProperties } from "react";
import type { Values } from "./schema";

/** `c` is a color, and then the finer kinds that a scheme may paint over it. */
const K = ({ c, children }: { c: string; children: string }) => {
  const [color, ...finer] = c.split(" ");
  return <span className={[color, ...finer.map((it) => `syn-${it}`)].join(" ")} style={{ "--as": `var(--${color})` } as CSSProperties}>{children}</span>;
};
/** Names with no color but the one a scheme gives them. */
const N = ({ c, children }: { c: string; children: string }) => <span className={c.replace(/(^| )/g, "$1syn-")}>{children}</span>;

export function EditorPreview({ values }: { values: Values }) {
  const size = values["editor.tabSize"];
  const unit = values["editor.insertSpaces"] ? " ".repeat(size) : "\t";
  const lines = [
    <K c="syn-doc">{"/** Greets everyone, so you can judge long lines and word wrap with your current settings. */"}</K>,
    <>
      <K c="syn-keyword">export function </K>
      <K c="syn-function">greet</K>
      {"("}
      <span className="syn-parameter">names</span>
      {": string[]) {"}
    </>,
    <>
      {unit}
      <K c="syn-keyword">return </K>
      <span className="syn-parameter">names</span>
      {".map((name) => "}
      <K c="syn-string">{"`Hello, ${name}`"}</K>
      {") !== null;"}
    </>,
    <>{"}"}</>,
    <K c="syn-comment">{"// The rest shows the other kinds of token."}</K>,
    <>
      <K c="syn-meta">@sealed</K> <K c="syn-keyword">class </K>
      <span className="syn-class-name">Guests</span>
      {"<"}
      <K c="syn-type-parameter">T</K>
      {"> { "}
      <K c="syn-property">limit</K>
      {" = "}
      <K c="syn-number">42</K>
      {"; "}
      <K c="syn-property">title</K>
      {" = "}
      <K c="syn-tag">{"<b "}</K>
      <K c="syn-attribute">id</K>
      {"="}
      <K c="syn-string">{'"a"'}</K>
      <K c="syn-tag">{" />"}</K>
      {" }"}
    </>,
    <>
      <K c="syn-keyword">abstract class </K>
      <N c="class-name abstract-class">Room</N> <K c="syn-keyword">implements </K>
      <N c="class-name interface">Place</N>
      {" { "}
      <K c="syn-keyword">static </K>
      <K c="syn-property static-field">count</K>
      {": "}
      <K c="syn-keyword primitive">number</K>
      {"; "}
      <K c="syn-function method">open</K>
      {"() {} }"}
    </>,
    <>
      <K c="syn-keyword">enum </K>
      <N c="class-name enum">Size</N>
      {" { "}
      <K c="syn-property static-field enum-member">Small</K>
      {" } "}
      <K c="syn-keyword">type </K>
      <N c="class-name type-alias">Sizes</N>
      {" = "}
      <N c="class-name enum">Size</N>
      {"[]; "}
      <K c="syn-keyword">const </K>
      <N c="constant">MAX</N>
      {" = "}
      <K c="syn-number">8</K>
      {";"}
    </>,
    <>
      <K c="syn-keyword">let </K>
      <N c="variable reassigned-variable">total</N>
      {" = "}
      <N c="constant">MAX</N>
      {"; "}
      <N c="variable reassigned-variable">total</N>
      {"++; "}
      <K c="syn-keyword">const </K>
      <N c="variable">room</N>
      {" = "}
      <K c="syn-function call">find</K>
      {"("}
      <N c="variable reassigned-variable">total</N>
      {");"}
    </>,
  ];
  return (
    <div className="preview code-sample" style={{ tabSize: size }} aria-label="Editor preview">
      {lines.map((line, i) => (
        <div key={i} className={i === 2 ? "line current" : "line"}>
          {values["editor.lineNumbers"] && <span className="number">{i + 1}</span>}
          <span className={values["editor.wordWrap"] ? "text wrap" : "text"}>{line}</span>
        </div>
      ))}
    </div>
  );
}

export function TerminalPreview({ values }: { values: Values }) {
  return (
    <div
      className="preview terminal-preview"
      aria-label="Terminal preview"
      style={{
        fontFamily: fontStack(values["terminal.fontFamily"]),
        fontSize: values["terminal.fontSize"],
        // xterm's line height is a multiple of the font's own height, not of its size.
        lineHeight: values["terminal.lineHeight"] * 1.25,
      }}
    >
      <div>
        <K c="ansi-green">~/project</K> deno task dev
      </div>
      <div>
        <K c="ansi-cyan">ready</K> in 120 ms
      </div>
      <div>
        <K c="ansi-green">~/project</K>{" "}
        <span className={`cursor ${values["terminal.cursorStyle"]}${values["terminal.cursorBlink"] ? " blink" : ""}`}>
          {" "}
        </span>
      </div>
    </div>
  );
}
