/** Settings > Project: the toolchain pins and Prettier options of the open project's brisa.json. */
import { message } from "../dialog";
import { useEffect, useRef, useState } from "react";
import { readFile, toolchainSuggest, writeFile, type Suggestion } from "../backend";
import { baseName, useProject } from "../project";
import { Control } from "./controls";
import { useOn } from "../plugins/store";
import { ProjectColors } from "./ProjectColors";
import { sorted } from "./order";
import { edit, isVersion, PRETTIER, read, TOOLS, type PrettierKey, type ToolKey } from "./projectConfig";

export function ProjectPanel() {
  const { root, openFile } = useProject();
  const file = `${root}/brisa.json`;
  const text = useRef("");
  const [config, setConfig] = useState(() => read(""));
  const [missing, setMissing] = useState(false);
  const queue = useRef(Promise.resolve());
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  useEffect(() => {
    let current = true;
    void toolchainSuggest(root).then((list) => current && setSuggestions(list), () => {});
    return () => {
      current = false;
    };
  }, [root]);

  useEffect(() => {
    let current = true;
    const load = async () => {
      const disk = await readFile(file).catch(() => null);
      if (!current) return;
      // Our own writes are already applied; a read between two of them would step back.
      if (disk === null) return void setMissing(true);
      setMissing(false);
      if (disk !== text.current) {
        text.current = disk;
        setConfig(read(disk));
      }
    };
    void load();
    const onChange = () => void load();
    window.addEventListener("brisa:fs", onChange);
    return () => {
      current = false;
      window.removeEventListener("brisa:fs", onChange);
    };
  }, [file]);

  const change = (path: ["toolchain" | "prettier" | "preview", string], value: unknown) => {
    if (config.broken) return;
    const next = edit(text.current, path, value);
    text.current = next;
    setConfig(read(next));
    setMissing(false);
    queue.current = queue.current
      .then(() => next === text.current ? writeFile(file, next) : undefined)
      .catch((e) => void message(String(e), { kind: "error" }));
  };

  return (
    <>
      {useOn("appearance") && <ProjectColors name={baseName(root)} />}
      <h3>brisa.json</h3>
      <p className="note">
        Stored in <code>{baseName(root)}/brisa.json</code>, which you commit. Comments and other entries in the file are kept.{" "}
        {!missing && <button className="link" onClick={() => openFile(file)}>Edit as JSON</button>}
        {missing && " The file does not exist yet: the first change creates it."}
      </p>
      {config.broken && (
        <div className="problems" role="alert">
          <p>brisa.json is not valid JSON, so these controls are off and the file is not overwritten.</p>
          <button onClick={() => openFile(file)}>Open the file</button>
        </div>
      )}
      <h3>Prettier</h3>
      <div className="group">
        {sorted(Object.keys(PRETTIER) as PrettierKey[], (key) => PRETTIER[key].label).map((key) => {
          const it = PRETTIER[key];
          const set = key in config.prettier;
          return (
            <div key={key} className={`option${set ? " modified" : ""}`}>
              <div className="about">
                <div className="title">
                  {it.label}
                  {set && (
                    <button className="reset" disabled={config.broken} onClick={() => change(["prettier", key], undefined)}>
                      ↺ Reset
                    </button>
                  )}
                </div>
                <p>{it.description}</p>
                <code>prettier.{key}</code>
              </div>
              <Control
                key={set ? "set" : "default"}
                definition={it}
                value={config.prettier[key] ?? it.default}
                disabled={config.broken}
                onChange={(value) => change(["prettier", key], value)}
              />
            </div>
          );
        })}
      </div>
      <p className="note">
        These apply only where no <code>.prettierrc</code> or other Prettier config file sets the option.{" "}
        <code>.prettierignore</code>, <code>.gitignore</code> and <code>.editorconfig</code> are always respected: ignored
        files are never formatted.
      </p>
      <h3>Toolchain</h3>
      <div className="group">
        {sorted(TOOLS, (it) => it.label).map(({ key, label, hint }) => (
          <Pin key={key} tool={key} suggestions={suggestions.filter((s) => s.tool === key)} label={label} hint={hint} value={config.toolchain[key]} disabled={config.broken} onChange={change} />
        ))}
      </div>
      <p className="note">Exact versions. They download when set, and new terminals use them. Empty means the global one. Suggestions come from the nearest <code>package.json</code>, the global install and earlier downloads.</p>
      <h3>Web Preview</h3>
      <div className="group">
        <div className={`option${config.preview.detect ? "" : " modified"}`}>
          <div className="about">
            <div className="title">
              Detect servers and render
              {!config.preview.detect && (
                <button className="reset" disabled={config.broken} onClick={() => change(["preview", "detect"], undefined)}>
                  ↺ Reset
                </button>
              )}
            </div>
            <p>Reads the ports this project's terminals listen on, and renders pages in the background. Off stops both for this project.</p>
            <code>preview.detect</code>
          </div>
          <Control
            key={config.preview.detect ? "on" : "off"}
            definition={{ type: "boolean", label: "Detect servers and render", default: true, description: "" }}
            value={config.preview.detect}
            disabled={config.broken}
            onChange={(value) => change(["preview", "detect"], value === false ? false : undefined)}
          />
        </div>
      </div>
    </>
  );
}

type PinProps = {
  tool: ToolKey;
  label: string;
  hint: string;
  value?: string;
  suggestions: Suggestion[];
  disabled: boolean;
  onChange: (path: ["toolchain", string], value: unknown) => void;
};

function Pin({ tool, label, hint, value, suggestions, disabled, onChange }: PinProps) {
  const [typed, setTyped] = useState<string>();
  const shown = typed ?? value ?? "";
  const bad = shown !== "" && !isVersion(shown);
  const commit = () => {
    if (typed === undefined) return;
    const next = typed.trim().replace(/^v/, "");
    if (next === "") onChange(["toolchain", tool], undefined);
    else if (isVersion(next)) onChange(["toolchain", tool], next);
    else return;
    setTyped(undefined);
  };
  const pick = (version: string) => {
    onChange(["toolchain", tool], version);
    setTyped(undefined);
  };
  const offered = suggestions.filter((s) => s.version !== value);
  return (
    <div className={`option${value ? " modified" : ""}`}>
      <div className="about">
        <div className="title">
          {label}
          {value && (
            <button className="reset" disabled={disabled} onClick={() => onChange(["toolchain", tool], undefined)}>
              ↺ Unpin
            </button>
          )}
        </div>
        <code>toolchain.{tool}</code>
        {bad && <p className="override">Use an exact version such as {hint}.</p>}
        {!value && offered.length > 0 && (
          <div className="suggest">
            {offered.map(({ version, source }) => (
              <button key={version} disabled={disabled} title={`Pin ${version}`} onClick={() => pick(version)}>
                {version} <span>{source}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <input
        className="pin"
        aria-label={`${label} version`}
        placeholder={offered[0] ? `e.g. ${offered[0].version}` : `Global (e.g. ${hint})`}
        list={`pin-${tool}`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        disabled={disabled}
        value={shown}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <datalist id={`pin-${tool}`}>
        {suggestions.map(({ version, source }) => (
          <option key={version} value={version} label={source} />
        ))}
      </datalist>
    </div>
  );
}
