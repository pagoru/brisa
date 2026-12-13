/** The line of a search result. It gets its colors once it scrolls into view, so long lists stay quick. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Match } from "../backend";
import { baseName } from "../project";
import { colorLine, cutAt, highlighterFor, parserFor, type Span } from "./highlightLine";

/** `trim` drops the indentation. */
export function Snippet({ match, trim }: { match: Match; trim?: boolean }) {
  const { path, found, after } = match;
  const before = trim ? match.before.trimStart() : match.before;
  const text = before + found + after;
  const element = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const [spans, setSpans] = useState<Span[]>();

  useEffect(() => {
    const node = element.current!;
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        watcher.disconnect();
      }
    }, { root: node.closest(".results") ?? null });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    let stale = false;
    const name = baseName(path);
    parserFor(name).then((parser) => {
      if (stale || !parser) return;
      setSpans(colorLine(text, parser, highlighterFor(name)));
    });
    return () => {
      stale = true;
    };
  }, [seen, path, text]);

  const pieces = useMemo(
    () => cutAt(spans ?? [{ text, className: "" }], before.length, before.length + found.length),
    [spans, text, before.length, found.length],
  );
  return (
    <code ref={element}>
      {pieces.map((piece, i) =>
        piece.inside
          ? <mark key={i} className={piece.className || undefined}>{piece.text}</mark>
          : <span key={i} className={piece.className || undefined}>{piece.text}</span>
      )}
    </code>
  );
}
