/** Signing in to GitHub with the `gh` command: used in Settings and in New Project. */
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { githubLogin, githubLoginCancel, githubLogout, githubStatus, type GithubStatus } from "./backend";
import { githubMark } from "./icons";
import "./githubAccount.css";

type Props = {
  /** Called with the account name once signed in, and with null once signed out. */
  onChange?: (login: string | null) => void;
  /** Shorter text, for a banner. */
  compact?: boolean;
};

export function GithubAccount({ onChange, compact }: Props) {
  const [status, setStatus] = useState<GithubStatus>();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    githubStatus().then((s) => (setStatus(s), onChange?.(s.login)), (e) => setProblem(String(e)));
  useEffect(() => void refresh(), []);
  useEffect(() => {
    const done = listen<string>("github-login", (e) => {
      setCode("");
      setBusy(false);
      setProblem(e.payload);
      void refresh();
    });
    return () => void done.then((off) => off());
  }, []);

  const signIn = async () => {
    setBusy(true);
    setProblem("");
    try {
      setCode(await githubLogin());
    } catch (e) {
      setBusy(false);
      setProblem(String(e));
    }
  };
  const cancel = () => (void githubLoginCancel(), setCode(""), setBusy(false));
  const signOut = async () => {
    setBusy(true);
    try {
      await githubLogout();
    } catch (e) {
      setProblem(String(e));
    }
    setBusy(false);
    void refresh();
  };

  if (!status) return <div className="hint">Checking GitHub…</div>;
  return (
    <div className={`github-account${compact ? " compact" : ""}`}>
      {status.login ? (
        <div className="who">
          <span className="dot on" />
          <span>
            <b>{status.login}</b>
            <span className="hint"> · signed in with the GitHub CLI {status.version}</span>
          </span>
          <button onClick={signOut} disabled={busy}>Sign out</button>
        </div>
      ) : !status.installed ? (
        <div className="hint">
          The GitHub CLI is not installed. Install it (<code>brew install gh</code>, or cli.github.com) and{" "}
          <button className="link" onClick={refresh}>check again</button>.
        </div>
      ) : (
        <>
          <div className="who">
            <span className="dot" />
            <span>Not signed in</span>
            {!code && (
              <button className="primary" onClick={signIn} disabled={busy}>
                {githubMark}Sign in with GitHub
              </button>
            )}
          </div>
          {code && (
            <div className="device">
              <span className="hint">Your browser opened. Enter this code on GitHub:</span>
              <div className="code">{code}</div>
              <div className="who">
                <span className="hint">Waiting for you to approve…</span>
                <button onClick={cancel}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
      {!compact && (
        <p className="hint">
          Lists and clones your repositories and creates private ones. Brisa runs <code>gh auth login --web</code> and
          stores no tokens: they stay in the CLI and your system keychain.
        </p>
      )}
      {problem && <div className="problem">{problem}</div>}
    </div>
  );
}
