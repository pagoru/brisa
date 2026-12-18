/** Top of Settings > Languages: installs whatever Brisa can download for every language, in one click. */
import { useState } from "react";
import { ErrorText } from "../ErrorText";
import { installable, installPrograms } from "../languages/install";

export function InstallEverything() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const names = installable();
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Install everything</div>
          <p>
            Downloads {names.join(", ")} into Brisa’s own cache, skipping what is already found. Rust’s cargo and rustc, PHP and Composer need a
            system installer: each has its command below.
          </p>
          {problem && <ErrorText title="Install everything" text={problem} />}
        </div>
        <div className="update-actions">
          <button
            className="action"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setProblem("");
              void installPrograms(names).then((failed) => (setProblem(failed ?? ""), setBusy(false)));
            }}
          >
            {busy ? "Installing…" : "Install all"}
          </button>
        </div>
      </div>
    </div>
  );
}
