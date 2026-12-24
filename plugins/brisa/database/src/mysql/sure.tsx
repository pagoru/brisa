/** Asks before a database changes. One that is in production wants its name typed, so a habit does not answer. */
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ask as confirm } from "@brisa/parts/dialog";
import type { MyProject } from "./api";

type Question = { text: string; ok: string; /** Asked even where the name is not. */ always?: boolean };
type Sure = (question: Question) => Promise<boolean>;
const Context = createContext<Sure>(async () => true);
export const useSure = () => useContext(Context);

export function SureProvider({ project, children }: { project?: MyProject; children: ReactNode }) {
  const [open, setOpen] = useState<Question & { done: (yes: boolean) => void }>();
  const [typed, setTyped] = useState("");
  const name = project?.database ?? "";
  const sure: Sure = (question) => {
    if (project?.options.askName && !project.copy) return new Promise((done) => (setTyped(""), setOpen({ ...question, done })));
    return question.always ? confirm(question.text, { title: "Database", kind: "warning", okLabel: question.ok }) : Promise.resolve(true);
  };
  const end = (yes: boolean) => (open?.done(yes), setOpen(undefined));
  return (
    <Context.Provider value={sure}>
      {children}
      {open && createPortal(
        <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && end(false)}>
          <form className="dialog krv-dialog" role="alertdialog" aria-label="Are you sure?" onKeyDown={(e) => e.key === "Escape" && end(false)} onSubmit={(e) => (e.preventDefault(), typed.trim() === name && end(true))}>
            <strong>{project!.options.name || project!.server.name} is in production</strong>
            <span>{open.text}</span>
            <span className="hint">Type {name} to go on.</span>
            <input autoFocus aria-label="Name of the database" spellCheck={false} autoCapitalize="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <div className="buttons">
              <button type="button" onClick={() => end(false)}>Cancel</button>
              <button className="primary" disabled={typed.trim() !== name}>{open.ok}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </Context.Provider>
  );
}
