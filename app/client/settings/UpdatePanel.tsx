/** Settings > Updates: the installed build, the newest one, and updating now. */
import { ask, message } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { updateCheck, updateReady, updateStart, updateStatus, type Latest, type UpdateStatus } from "../backend";
import { restart, useRestarting } from "../restart";

const when = (date: string | number) =>
  new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const short = (commit: string) => commit.slice(0, 8) || "unknown commit";
const fail = (e: unknown) => message(String(e), { title: "Update", kind: "error" });

export function UpdatePanel({ channel }: { channel: string }) {
  const [status, setStatus] = useState<UpdateStatus>();
  const [ready, setReady] = useState(false);
  const [latest, setLatest] = useState<Latest>();
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const [commit, setCommit] = useState("");
  const restarting = useRestarting();

  const refresh = () => {
    updateStatus().then(setStatus, console.error);
    updateReady().then(setReady, console.error);
  };
  const check = () => {
    setChecking(true);
    setProblem("");
    updateCheck(channel)
      .then(setLatest, (e) => setProblem(String(e)))
      .finally(() => setChecking(false));
    refresh();
  };
  useEffect(check, [channel]);
  // Follow an update while it runs, also one that `brisa` started in the background.
  useEffect(() => {
    if (!status?.running) return;
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [status?.running]);

  const start = () => updateStart(channel).then(refresh, fail);
  const install = () => updateStart(channel, commit).then(refresh, fail);
  const askRestart = async () => {
    const sure = await ask("Restart Brisa? Running terminals stop and temporary projects are discarded.", {
      title: "Restart to update",
      okLabel: "Restart",
    });
    if (sure) await restart();
  };

  if (!status) return null;
  const summary = restarting
    ? "Restarting…"
    : status.running
    ? `Updating… A canary build takes a few minutes, and you can keep working.${status.restarts ? " Brisa restarts when it is done." : ""}`
    : ready
    ? "A new version is installed. Restart to use it."
    : checking
    ? "Checking…"
    : problem
    ? problem
    : !latest
    ? ""
    : !latest.name
    ? "There is no release yet."
    : latest.available
    ? "An update is available."
    : "Up to date.";

  return (
    <>
      <div className="group">
        <div className="option">
          <div className="about">
            <div className="title">Installed: {status.version}</div>
            <p>
              <code>{short(status.commit)}</code>
              {status.branch && ` on ${status.branch}`}
              {status.date && `, committed ${when(status.date)}`}
            </p>
            {status.installed && <p>Last installed {when(status.installed * 1000)}</p>}
          </div>
        </div>
        <div className="option">
          <div className="about">
            <div className="title">
              Latest {channel === "stable" ? "release" : "canary"}
              {latest?.name && `: ${latest.name}`}
              {latest?.commit && <code>{short(latest.commit)}</code>}
            </div>
            <p className={problem ? "error" : undefined}>{summary}</p>
            {latest?.unknown && latest.available && <p>This build was made from commits that are not published.</p>}
            {status.failed && !status.running && (
              <p className="error">The last update failed. {status.reason || "See the log below."}</p>
            )}
          </div>
          <div className="update-actions">
            <button className="action" disabled={checking || status.running} onClick={check}>Check now</button>
            {ready && !status.running
              ? <button className="primary" onClick={() => void askRestart()}>Restart</button>
              : (
                <button
                  className="primary"
                  disabled={status.running || !status.can_update || !latest?.name}
                  title={status.can_update ? undefined : "Updating from here works on macOS and Linux"}
                  onClick={() => void start()}
                >
                  {status.running ? "Updating…" : latest?.available ? "Update now" : "Reinstall"}
                </button>
              )}
          </div>
        </div>
      </div>

      <div className="group">
        <div className="option">
          <div className="about">
            <div className="title">Install a commit</div>
            <p>Fetches and builds any commit on this computer, such as a pull request, and installs it. Takes a few minutes.</p>
          </div>
          <div className="update-actions">
            <input
              value={commit}
              placeholder="Commit hash"
              spellCheck={false}
              onChange={(e) => setCommit(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && commit.trim() && void install()}
            />
            <button className="action" disabled={status.running || !status.can_update || !commit.trim()} onClick={() => void install()}>
              Install
            </button>
          </div>
        </div>
      </div>

      {status.log && (
        <details open={status.running || status.failed}>
          <summary>Update log</summary>
          {/* Colors from the build tools are escape codes here. */}
          <pre className="update-log">{status.log.replace(/\x1b\[[0-9;]*m/g, "")}</pre>
        </details>
      )}

      {latest && latest.changes.length > 0 && (
        <>
          <h3>Recent changes</h3>
          <div className="group changes">
            {latest.changes.map((change) => (
              <div className={change.new ? "option modified" : "option"} key={change.commit}>
                <span>{change.subject}</span>
                <span className="date">{change.new && "new · "}{new Date(change.date).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <h3>Options</h3>
    </>
  );
}
