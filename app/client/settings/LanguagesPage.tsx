/** Settings > Languages: a list of languages with what each lacks, and the page of the selected one. */
import { useEffect, useReducer, useState, type ReactNode } from "react";
import { languagePrograms, type LanguageProgram } from "../backend";
import type { Language } from "../languages/languages";
import { installable, installPrograms, INSTALLED } from "../languages/install";
import { useProject } from "../project";
import { ErrorText } from "../ErrorText";
import { iconOf, LanguagePanel, lookAt, stateOf } from "./LanguagePanel";
import { setting } from "./store";

type Props = {
  /** The languages to list: all of them, or those a search names. */
  shown: Language[];
  open: boolean;
  /** The settings of a language, as rows. */
  rows: (language: Language) => ReactNode;
  pathOf: (language: Language) => string;
};

export function LanguagesPage({ shown, open, rows, pathOf }: Props) {
  const { root } = useProject();
  const [selected, select] = useState(shown[0]?.id);
  const [found, setFound] = useState<Record<string, LanguageProgram[]>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [asked, again] = useReducer((n: number) => n + 1, 0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const container = setting("languages.php.container");
  const paths = shown.map(pathOf).join("\n");

  useEffect(() => {
    window.addEventListener(INSTALLED, again);
    return () => window.removeEventListener(INSTALLED, again);
  }, []);
  useEffect(() => {
    if (!open) return;
    let current = true;
    for (const it of shown) {
      languagePrograms(root, it.id, pathOf(it), it.id === "php" ? container : "").then(
        (list) => current && (setFound((all) => ({ ...all, [it.id]: list })), setProblems((all) => ({ ...all, [it.id]: "" }))),
        (e) => current && setProblems((all) => ({ ...all, [it.id]: String(e) })),
      );
    }
    return () => {
      current = false;
    };
  }, [root, paths, container, open, asked]);

  const language = shown.find((it) => it.id === selected) ?? shown[0];
  const lacking = shown.reduce((n, it) => n + lookAt(it, found[it.id]).missing.length, 0);
  if (!language) return null;
  return (
    <div className="languages-page">
      <div className="languages-top">
        <p>{lacking ? `${lacking} tool${lacking === 1 ? "" : "s"} Brisa can download ${lacking === 1 ? "is" : "are"} missing.` : "Everything Brisa can download is installed."}</p>
        <button
          className="action"
          disabled={busy || !lacking}
          title={`Downloads ${installable().join(", ")} into Brisa’s own cache, skipping what is already found.`}
          onClick={() => {
            setBusy(true);
            setFailed("");
            void installPrograms(installable()).then((e) => (setFailed(e ?? ""), setBusy(false)));
          }}
        >
          {busy ? "Installing…" : "Install all"}
        </button>
      </div>
      {failed && <ErrorText title="Install all" text={failed} />}
      <div className="languages-split">
        <div className="languages-list" role="listbox" aria-label="Languages">
          {shown.map((it) => {
            const [look, text] = stateOf(it, found[it.id]);
            return (
              <button key={it.id} role="option" aria-selected={it === language} className={`language-item${it === language ? " on" : ""}`} onClick={() => select(it.id)}>
                <span className="logo">{iconOf(it)}</span>
                <span className="text">
                  <b>{it.name}</b>
                  <span>{it.short}</span>
                  <span>{text}</span>
                </span>
                <span className={`dot ${look}`} />
              </button>
            );
          })}
        </div>
        <div className="languages-detail">
          <LanguagePanel key={language.id} language={language} found={found[language.id]} problem={problems[language.id] ?? ""} recheck={() => (setFound(({ [language.id]: _, ...rest }) => rest), again())}>
            {rows(language)}
          </LanguagePanel>
        </div>
      </div>
    </div>
  );
}
