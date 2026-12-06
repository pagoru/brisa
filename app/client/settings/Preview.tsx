/** Samples that show the editor and terminal settings as they change. */
import { fontStack } from "./apply";
import type { Values } from "./schema";

const K = ({ c, children }: { c: string; children: string }) => <span style={{ color: `var(--${c})` }}>{children}</span>;

export function EditorPreview({ values }: { values: Values }) {
  const size = values["editor.tabSize"];
  const unit = values["editor.insertSpaces"] ? " ".repeat(size) : "\t";
  const lines = [
    <K c="syn-doc">{"/** Greets everyone, so you can judge long lines and word wrap with your current settings. */"}</K>,
    <>
      <K c="syn-keyword">export function </K>
      <K c="syn-function">greet</K>
      {"(names: string[]) {"}
    </>,
    <>
      {unit}
      <K c="syn-keyword">return </K>
      {"names.map((name) => "}
      <K c="syn-string">{"`Hello, ${name}`"}</K>
      {") !== null;"}
    </>,
    <>{"}"}</>,
  ];
  return (
    <div className="preview" style={{ tabSize: size }} aria-label="Editor preview">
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
