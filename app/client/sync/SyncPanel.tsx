/** Settings > Sync: the repository, its status and the conflict notes. */
import { ask, message } from "../dialog";
import { useState } from "react";
import { syncCreateRepository, syncVisibility } from "../backend";
import { setShared } from "../settings/store";
import { definition, keys, type Key } from "../settings/schema";
import { pathOf, type Conflict } from "./merge";
import { SharedProjects } from "./SharedProjects";
import { configure, dismiss, syncNow, useSync, type Status } from "./store";
import "./sync.css";

const fail = (e: unknown) => message(String(e), { title: "Settings sync", kind: "error" });

/** Asks before using a repository anyone can read. */
async function allowed(visibility: string | null) {
  if (visibility !== "PUBLIC") return true;
  return await ask("Anyone can read this repository, including paths and comments in your settings.", {
    title: "Use a public repository?",
    kind: "warning",
    okLabel: "Use public repository",
  });
}

export function SyncPanel() {
  const sync = useSync();
  const [typed, setTyped] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [unchecked, setUnchecked] = useState(false);
  const address = (typed ?? sync.repository).trim();

  const run = (work: () => Promise<void>) => {
    setBusy(true);
    void work().catch(fail).finally(() => setBusy(false));
  };

  const turnOn = async (repository: string, visibility?: string | null) => {
    const found = visibility === undefined ? await syncVisibility(repository) : visibility;
    if (!(await allowed(found))) return;
    setUnchecked(found === null);
    setTyped(undefined);
    await configure(true, repository);
  };

  return (
    <div className="sync">
      <div className="group">
        <div className="option">
          <div className="about">
            <div className="title">Sync settings</div>
            <p>
              Keeps settings.json the same on your computers through a Git repository of yours. Values marked “Only this
              computer” stay here.
            </p>
          </div>
          <button
            className="switch"
            role="switch"
            aria-label="Sync settings"
            aria-checked={sync.enabled}
            disabled={busy || (!sync.enabled && !address)}
            onClick={() => run(() => (sync.enabled ? configure(false, sync.repository) : turnOn(address)))}
          />
        </div>

        <div className="option wide">
          <div className="about">
            <div className="title">Repository</div>
            <p>A private repository used only for this. Brisa signs in with your own git setup and stores no tokens.</p>
          </div>
          <div className="repository">
            <input
              aria-label="Repository address"
              placeholder="git@github.com:you/brisa-settings.git"
              value={typed ?? sync.repository}
              disabled={busy || sync.enabled}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && address && run(() => turnOn(address))}
            />
            {!sync.enabled && (
              <button
                className="action"
                disabled={busy}
                title="Uses the GitHub CLI (gh) and your login there"
                onClick={() =>
                  run(async () => {
                    const made = await syncCreateRepository();
                    await turnOn(made.address, made.visibility);
                  })
                }
              >
                Create private repository on GitHub
              </button>
            )}
          </div>
          {sync.enabled && unchecked && <p className="note">Brisa could not check that this repository is private.</p>}
        </div>

        {sync.enabled && (
          <div className="option">
            <StatusLine status={sync.status} />
            <button className="action" disabled={sync.status.kind === "syncing"} onClick={() => void syncNow()}>
              Sync now
            </button>
          </div>
        )}
      </div>

      {sync.enabled && sync.status.kind === "attention" && sync.status.keepMine && (
        <div className="problems" role="alert">
          {sync.status.problems?.map((p) => (
            <p key={`${p.from}:${p.message}`}>
              Line {p.line}: {p.message}
            </p>
          ))}
          <p>Fix them on the computer that wrote them, or replace them with the settings of this one.</p>
          <button onClick={() => void syncNow(true)}>Keep this computer’s settings</button>
        </div>
      )}

      {sync.enabled && (
        <>
          <h3>Shared projects</h3>
          <p className="note">
            Projects with a GitHub origin join this list when you open them, and show on your other computers with
            Clone here. Only the repository is shared, never a folder path.
          </p>
          <SharedProjects />
        </>
      )}

      {sync.conflicts.length > 0 && (
        <>
          <h3>Changed on two computers</h3>
          <div className="group">
            {sync.conflicts.map((conflict) => <Note key={conflict.key} conflict={conflict} />)}
          </div>
        </>
      )}
    </div>
  );
}

function StatusLine({ status }: { status: Status }) {
  const text = {
    idle: "Waiting",
    syncing: "Syncing…",
    ok: status.kind === "ok" ? `Up to date, ${new Date(status.at).toLocaleTimeString()}` : "",
    offline: "Waiting for network",
    attention: "Needs attention",
  }[status.kind];
  return (
    <div className="about status" role="status">
      <div className="title">
        <span className={`light ${status.kind}`} />
        {text}
      </div>
      {(status.kind === "attention" || status.kind === "offline") && <p>{status.message}</p>}
    </div>
  );
}

const show = (value: unknown) => (value === undefined ? "the default" : value === "" ? "Monaco" : JSON.stringify(value));

function Note({ conflict: { key, kept, other, winner } }: { conflict: Conflict }) {
  const path = pathOf(key);
  const [name, project] = Array.isArray(path) ? path : [path];
  const label = (keys as string[]).includes(name) ? definition(name).label + (project ? `: ${project}` : "") : key;
  return (
    <div className="option">
      <div className="about">
        <div className="title">{label}</div>
        <p>
          Using {show(kept)} from {winner === "here" ? "this computer" : "the repository"}. The other value was{" "}
          {show(other)}.
        </p>
        <code>{key}</code>
      </div>
      <div className="choices">
        <button
          className="action"
          onClick={() => {
            setShared(path, other);
            dismiss(key);
          }}
        >
          Use {show(other)}
        </button>
        <button className="action" onClick={() => dismiss(key)}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
