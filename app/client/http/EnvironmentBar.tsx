/** Above a `.http` file: which environment its variables come from. */
import { useEffect, useState } from "react";
import { CHOSEN, chooseEnvironment, chosenEnvironment, environments } from "./store";
import { environmentNames } from "./variables";
import "./http.css";

export function EnvironmentBar({ root, path }: { root: string; path: string }) {
  const [names, setNames] = useState<string[]>([]);
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    const load = () =>
      environments(root, path).then(
        (all) => {
          if (disposed) return;
          const found = environmentNames(all);
          setNames(found);
          setChosen(chosenEnvironment(root, found));
          setError("");
        },
        (e) => !disposed && setError(String(e)),
      );
    load();
    window.addEventListener("brisa:fs", load);
    // Another file of the project may have picked one.
    window.addEventListener(CHOSEN, load);
    return () => {
      disposed = true;
      window.removeEventListener("brisa:fs", load);
      window.removeEventListener(CHOSEN, load);
    };
  }, [root, path]);

  return (
    <div className="http-environment">
      {error && <span className="error">{error}</span>}
      <label title="From http-client.env.json and http-client.private.env.json">
        Environment
        <select
          value={chosen}
          disabled={!names.length}
          onChange={(e) => {
            chooseEnvironment(root, e.target.value);
            setChosen(e.target.value);
          }}
        >
          <option value="">{names.length ? "None" : "No environment file"}</option>
          {names.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
    </div>
  );
}
