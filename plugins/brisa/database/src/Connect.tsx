/** Opens a connection, and asks what that needs: a password, or whether an SSH host is the right one. */
import { useEffect, useState, type FormEvent } from "react";
import { dbOpen, type Connection, type Failure, type Keep, type Secrets } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";
import { KeepSelect, useNoKeychain } from "@brisa/parts/database/Keep";
import { opened, refresh } from "./store";

type Given = { secrets: Secrets; trusted: string[]; keep?: Keep };
type Attempt = (given: Given) => Promise<void>;

/** Runs `attempt`, again with each answer. `kept` is where the passwords go now; without it there is a form that already has them, so they are not asked twice. */
export function useAttempt(attempt: Attempt, kept?: Keep) {
  const form = !kept;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Failure>();
  const [given, setGiven] = useState<Given>({ secrets: {}, trusted: [] });
  const noKeychain = useNoKeychain();
  const [chosen, setChosen] = useState<Keep>();
  const keep = chosen ?? (kept === "keychain" && noKeychain ? "none" : kept ?? "none");

  const start = async (next = given) => {
    setGiven(next);
    setBusy(true);
    setProblem(undefined);
    try {
      await attempt(next);
      return true;
    } catch (e) {
      setProblem(failure(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (problem?.kind !== "password") return;
    const data = new FormData(e.currentTarget);
    const key = problem.secret === "ssh" ? "ssh" : "password";
    void start({ ...given, secrets: { ...given.secrets, [key]: String(data.get("secret") ?? "") }, keep });
  };

  const trouble = problem && (
    problem.kind === "hostKey"
      ? (
        <div className="db-ask">
          <p>The SSH host <b>{problem.host}</b> is not known. Check that this is its key:</p>
          <code>{problem.fingerprint}</code>
          <div className="db-buttons">
            <button className="main" onClick={() => void start({ ...given, trusted: [...given.trusted, problem.fingerprint] })}>Trust and Connect</button>
            <button onClick={() => setProblem(undefined)}>Cancel</button>
          </div>
        </div>
      )
      : problem.kind === "password" && !form
      ? (
        <form key={problem.secret} className="db-ask" onSubmit={submit}>
          <p>{problem.message}</p>
          <input name="secret" type="password" autoFocus aria-label="Password" placeholder={problem.secret === "ssh" ? "SSH password or passphrase" : "Database password"} />
          <label>Save it <KeepSelect value={keep} noKeychain={noKeychain} onChange={setChosen} /></label>
          <div className="db-buttons">
            <button className="main">Connect</button>
            <button type="button" onClick={() => setProblem(undefined)}>Cancel</button>
          </div>
        </form>
      )
      : <div className="db-error">{said(problem)}</div>
  );
  return { busy, trouble, start, asking: problem?.kind === "hostKey" || (problem?.kind === "password" && !form) };
}

/** What a card shows in place of its content while its connection is closed. `auto` connects without being asked. */
export function Connect({ root, connection, lost, auto }: { root: string; connection: Connection; lost?: string; auto?: boolean }) {
  const { busy, trouble, start, asking } = useAttempt(async ({ secrets, trusted, keep }) => {
    const unsaved = await dbOpen(root, connection.id, secrets, trusted, keep);
    opened(connection.id, unsaved ? `Connected, but the password was not saved. ${said(unsaved)}` : "");
    if (keep) void refresh(root);
  }, connection.keep);
  useEffect(() => { if (auto && !lost) void start(); }, []);
  return (
    <div className="db-connect">
      {lost && !trouble && !busy && <div className="db-error">{lost}</div>}
      {trouble}
      {!asking && (
        <button className="db-button" disabled={busy} onClick={() => void start()}>
          {busy ? "Connecting…" : lost || trouble ? "Try Again" : `Connect to ${connection.name}`}
        </button>
      )}
    </div>
  );
}
