/** Settings > Languages, the page of one language: how it is doing in this project, its programs and its settings. */
import { isOn } from "../plugins/store";
import { useEffect, useReducer, useState, type ReactNode } from "react";
import type { LanguageProgram } from "../backend";
import { ErrorText } from "../ErrorText";
import type { Language } from "../languages/languages";
import { onStatus, restartServer, statusOf, type Status } from "../lsp/session";
import { installable, installPrograms } from "../languages/install";
import { languageIcon } from "../icons";
import { sorted } from "./order";
import { showSettings, useProject } from "../project";

const STATES: Record<Status["state"], string> = {
  off: "Turned off below.",
  unused: "Not started: this project does not use the language.",
  starting: "Starting…",
  running: "Running.",
  stopped: "Not running.",
};

export const iconOf = (language: Language) => languageIcon(language.id === "typescript" ? "node-ts" : language.id);

/** What a language still lacks, from the programs found. `found` is undefined while it checks. */
export function lookAt(language: Language, found?: LanguageProgram[]) {
  const works = (name: string) => {
    const program = found?.find((p) => p.name === name);
    return !!program && !program.error && (!!program.path || !!program.version);
  };
  const served = !!found?.some((p) => language.servers.includes(p.name) && p.path && !p.error);
  const missing = found ? installable(language.id).filter((name) => !works(name) && !(language.servers.includes(name) && served)) : [];
  const system = found
    ? Object.entries(language.programs).filter(([name, p]) => !p.auto && !works(name) && !(language.servers.includes(name) && served)).length
    : 0;
  return { works, served, missing, system };
}

/** The line and the color of a language in the list. */
export function stateOf(language: Language, found?: LanguageProgram[]): [string, string] {
  // Each language is a plugin of the same name.
  if (!isOn(language.id)) return ["", "Turned off"];
  if (!found) return ["", "Checking…"];
  const { missing, system } = lookAt(language, found);
  if (missing.length) return ["warn", `${missing.length} to install`];
  if (system) return ["warn", `${system} need${system === 1 ? "s" : ""} a system installer`];
  return ["good", "Ready"];
}

type Props = { language: Language; found?: LanguageProgram[]; problem: string; recheck: () => void; children: ReactNode };

export function LanguagePanel({ language, found, problem, recheck, children }: Props) {
  const { root } = useProject();
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [installing, setInstalling] = useState<string[]>([]);
  const [failed, setFailed] = useState("");
  useEffect(() => onStatus(changed), []);
  const runInstall = async (names: string[]) => {
    setInstalling(names);
    setFailed((await installPrograms(names, `Installing ${language.name} tools`)) ?? "");
    setInstalling([]);
  };

  const status = language.server ? statusOf(root, language.id) : undefined;
  const { works, served, missing } = lookAt(language, found);
  return (
    <div className="language-page">
      <div className="language-head">
        <span className="logo">{iconOf(language)}</span>
        <div>
          <h3>{language.name}</h3>
          <p>{language.about}</p>
        </div>
      </div>
      <div className="group">
        <div className="option">
          <div className="about">
            <div className="title">In this project</div>
            <p>{status ? STATES[status.state] : "Brisa’s own service runs it."}</p>
            {status?.reason && <ErrorText title={`${language.name}: the language server stopped`} text={status.reason} />}
            {(problem || failed) && <ErrorText title={language.name} text={problem || failed} />}
          </div>
          <div className="update-actions">
            {!language.server && <button className="action" onClick={() => showSettings("project")}>Choose versions</button>}
            {status && !["off", "unused"].includes(status.state) && (
              <button className="action" onClick={() => void restartServer(root, language.id)}>Restart</button>
            )}
            <button className="action" onClick={recheck}>Check again</button>
          </div>
        </div>
      </div>
      <div className="group">
        <div className="option heading">
          <div className="title">Tools</div>
          {missing.length > 0 && (
            <button className="action" disabled={installing.length > 0} onClick={() => void runInstall(missing)}>
              {installing.length ? "Installing…" : `Install all (${missing.length})`}
            </button>
          )}
        </div>
        {sorted(Object.entries(language.programs), ([name]) => name).map(([name, { use, install, contained, auto }]) => {
          const program = found?.find((p) => p.name === name);
          const ok = works(name);
          // With one server working, the other ones are not missed.
          const spare = !ok && !program?.error && served && language.servers.includes(name);
          const [label, look] = !found ? ["Checking…", ""]
            : ok ? ["Found", "good"]
            : program?.path || program?.error ? ["Does not work", "bad"]
            : spare ? ["Not needed", ""] : ["Not installed", "bad"];
          return (
            <div className="option" key={name}>
              <div className="about">
                <div className="title">{name} <span className={`badge ${look}`}>{label}</span></div>
                <p>{use}.</p>
                {program?.version && <p>{program.version}</p>}
                {program?.path && <code className="scroll">{program.path}</code>}
                {program?.container && <p>In the Docker container <code>{program.container}</code></p>}
                {program?.error && <ErrorText title={name} text={program.error} />}
                {found && !ok && contained && !program?.error && (
                  <p>If it is in a Docker container, start it and check again. Brisa looks in the ones that use this project’s files; name yours below if it is another.</p>
                )}
                {found && !ok && auto && !spare && <p>Downloads into Brisa’s own cache, not the system.</p>}
                {found && !ok && !auto && !spare && install && <p>Brisa cannot install this one itself: it needs a system installer.</p>}
                {found && !ok && install && !auto && !(contained && program?.error) && <Install what={install} />}
              </div>
              {found && !ok && auto && !spare && (
                <button className="action" disabled={installing.length > 0} onClick={() => void runInstall([name])}>
                  {installing.includes(name) ? "Installing…" : "Install"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}

function Install({ what }: { what: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <p>{what.startsWith("https:") ? "Get it from" : "Install it with"}:</p>
      <div className="install">
        <code className="scroll">{what}</code>
        <button className="action" onClick={() => void navigator.clipboard.writeText(what).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </>
  );
}
