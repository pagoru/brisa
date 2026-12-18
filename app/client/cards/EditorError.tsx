/** What went wrong with an open file, in a bar that leaves the editor usable. */
import { ErrorText } from "../ErrorText";

export function EditorError({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="editor-error" role="alert">
      <ErrorText title="Editor error" text={text} />
      <button className="action" aria-label="Dismiss" title="Dismiss" onClick={onClose}>×</button>
    </div>
  );
}
