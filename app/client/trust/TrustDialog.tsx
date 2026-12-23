/** Asks before Git runs programs that the project's own settings name. */
import { createPortal } from "react-dom";
import { message } from "../dialog";
import { baseName } from "../project";
import { askLater, trust, useTrust, useTrustWatch } from "./trust";
import "./trust.css";

export function TrustDialog({ root, shown }: { root: string; shown: boolean }) {
  useTrustWatch(root);
  const { question, later } = useTrust(root);
  if (!shown || !question || question.id === later) return null;

  const accept = () =>
    trust(root, question.id).catch((e) => message(String(e), { title: "Could not trust the project", kind: "error" }));

  return createPortal(
    <div className="scrim">
      <div className="dialog wide" role="alertdialog" aria-modal="true" aria-labelledby="trust-title" onKeyDown={(e) => e.key === "Escape" && askLater(root)} tabIndex={-1}>
        <strong id="trust-title">Trust “{baseName(root)}”?</strong>
        <div>This project wants Git to run its own commands. Git is off here until you trust it. Files, the editor and terminals work either way.</div>
        <div className="trust-list">
          {question.settings.map(({ module, name, value }, i) => (
            <div key={i}>
              <div className="hint">{name}{module && ` in ${module}`}</div>
              <code>{value}</code>
            </div>
          ))}
        </div>
        <div className="hint">Trust it only if you know where it comes from. Brisa asks again if these commands change.</div>
        <div className="buttons">
          <button autoFocus onClick={() => askLater(root)} title="Asks again the next time the project opens">Not Now</button>
          <button className="primary" onClick={() => void accept()}>Trust</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
