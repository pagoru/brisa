/** Settings > Languages: what a language needs, where it was found, and how it is doing in this project. */
import { useEffect, useReducer, useState } from "react";
import { languagePrograms, type LanguageProgram } from "../backend";
import { ErrorText } from "../ErrorText";
import type { Language } from "../languages/languages";
import { onStatus, restartServer, statusOf, type Status } from "../lsp/session";
import { installable, installPrograms, INSTALLED } from "../languages/install";
import { showSettings, useProject } from "../project";
import { setting } from "./store";

const STATES: Record<Status["state"], string> = {
  off: "Turned off below.",
  unused: "Not started: this project does not use the language.",
  starting: "Starting…",
  running: "Running.",
  stopped: "Not running.",
};

export function LanguagePanel({ language, path, open }: { language: Language; path: string; open: boolean }) {
  const { root } = useProject();
  const container = language.id === "php" ? setting("languages.php.container") : "";
  const [found, setFound] = useState<LanguageProgram[]>();
  const [problem, setProblem] = useState("");
  const [asked, again] = useReducer((n: number) => n + 1, 0);
  const [, changed] = useReducer((n: number) => n + 1, 0);

  const [installing, setInstalling] = useState<string[]>([]);
  useEffect(() => onStatus(changed), []);
  useEffect(() => {
    window.addEventListener(INSTALLED, again);
    return () => window.removeEventListener(INSTALLED, again);
  }, []);
  const runInstall = async (names: string[]) => {
    setInstalling(names);
    const failed = await installPrograms(names, `Installing ${language.name} tools`);
    setInstalling([]);
    if (failed) setProblem(failed);
  };
  useEffect(() => {
    if (!open) return;
    let current = true;
    setProblem("");
    languagePrograms(root, language.id, path, container).then(
      (list) => current && setFound(list),
      (e) => current && setProblem(String(e)),
    );
    return () => {
      current = false;
    };
  }, [root, language, path, container, open, asked]);

  const status = language.server ? statusOf(root, language.id) : undefined;
  const served = found?.some((p) => language.servers.includes(p.name) && p.path && !p.error);
  const missing = installable(language.id).filter((name) => {
    const program = found?.find((p) => p.name === name);
    const works = !!program && !program.error && (!!program.path || !!program.version);
    return found && !works && !(language.servers.includes(name) && served);
  });
  return (
    <div className="group language">
      <div className="option">
        <div className="about">
          <div className="title">In this project</div>
          <p>{status ? STATES[status.state] : language.about}</p>
          {status?.state === "unused" && <p>{language.about}</p>}
          {status?.reason && <ErrorText title={`${language.name}: the language server stopped`} text={status.reason} />}
          {problem && <ErrorText title={language.name} text={problem} />}
        </div>
        <div className="update-actions">
          {!language.server && <button className="action" onClick={() => showSettings("project")}>Choose versions</button>}
          {status && !["off", "unused"].includes(status.state) && (
            <button className="action" onClick={() => void restartServer(root, language.id)}>Restart</button>
          )}
          {missing.length > 0 && (
            <button className="action" disabled={installing.length > 0} onClick={() => void runInstall(missing)}>
              {installing.length ? "Installing…" : `Install all (${missing.length})`}
            </button>
          )}
          <button className="action" onClick={() => (setFound(undefined), again())}>Check again</button>
        </div>
      </div>
      {Object.entries(language.programs).map(([name, { use, install, contained, auto }]) => {
        const program = found?.find((p) => p.name === name);
        const works = !!program && !program.error && (!!program.path || !!program.version);
        // With one server working, the other ones are not missed.
        const spare = !works && !program?.error && served && language.servers.includes(name);
        const [label, look] = !found ? ["Checking…", ""]
          : works ? ["Found", "good"]
          : program?.path || program?.error ? ["Does not work", "bad"]
          : spare ? ["Not needed", ""] : ["Not installed", "bad"];
        return (
          <div className="option" key={name}>
            <div className="about">
              <div className="title">{name} <span className={`badge ${look}`}>{label}</span></div>
              <p>{use}.</p>
              {program?.version && <p>{program.version}</p>}
              {program?.path && <code>{program.path}</code>}
              {program?.container && <p>In the Docker container <code>{program.container}</code></p>}
              {program?.error && <ErrorText title={name} text={program.error} />}
              {found && !works && contained && !program?.error && (
                <p>If it is in a Docker container, start it and check again. Brisa looks in the ones that use this project’s files; name yours below if it is another.</p>
              )}
              {found && !works && auto && !spare && (
                <p className="install">
                  <button className="action" disabled={installing.length > 0} onClick={() => void runInstall([name])}>
                    {installing.includes(name) ? "Installing…" : "Install"}
                  </button>
                  Downloads into Brisa’s own cache, not the system.
                </p>
              )}
              {found && !works && !auto && !spare && install && <p>Brisa cannot install this one itself: it needs a system installer.</p>}
              {found && !works && install && !auto && !(contained && program?.error) && <Install what={install} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Install({ what }: { what: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="install">
      {what.startsWith("https:") ? "Get it from" : "Install it with"} <code>{what}</code>
      <button className="action" onClick={() => void navigator.clipboard.writeText(what).then(() => setCopied(true))}>
        {copied ? "Copied" : "Copy"}
      </button>
    </p>
  );
}
