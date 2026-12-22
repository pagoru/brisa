/** The same chats on another computer of the same person: with both on, or with a file. See docs/chat-computers.md. */
import { open, save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import type { Link } from "./api";
import { Box, useWork } from "./parts";
import { act } from "./store";

const KEYS = [{ name: "Chat keys", extensions: ["keys"] }];
const stop = () => void act({ do: "linkStop" }).catch(() => {});

/** On a new computer: the other one has to say yes. */
export function Mine({ link, onClose }: { link: Link | null; onClose: () => void }) {
  const [file, setFile] = useState("");
  const [password, setPassword] = useState("");
  const { busy, problem, run } = useWork();
  // It ends when the chats come, which closes this dialog.
  useEffect(() => {
    void run(() => act({ do: "linkBegin" }));
    return stop;
  }, []);
  if (file) {
    return (
      <Box title={`Open ${file.split(/[\\/]/).at(-1)}`} onClose={onClose} onSubmit={() => password && void run(() => act({ do: "openKeys", path: file, password })).then((done) => done && onClose())}>
        <input autoFocus type="password" value={password} placeholder="The password of the file" aria-label="The password of the file" onChange={(e) => setPassword(e.target.value)} />
        <div className={problem ? "error-text" : "hint"}>{problem || "This adds this computer to your chats, with their earlier messages."}</div>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!password || busy}>{busy ? "Opening…" : "Open"}</button>
        </div>
      </Box>
    );
  }
  const pick = async () => {
    const path = await open({ title: "Open Keys File", filters: KEYS });
    if (path) stop(), setFile(path);
  };
  return (
    <Box title="Confirm on your other computer" onClose={onClose}>
      {link?.digits ? (
        <>
          <div>Click Add there if it shows the same number:</div>
          <code className="chat-token big">{link.digits}</code>
        </>
      ) : problem ? <div className="error-text">{problem}</div> : (
        <>
          <div>In Brisa there, open Chat and choose Use on Another Computer in its menu.</div>
          <div className="hint">{link ? "Waiting for the other computer…" : "Asking…"}</div>
        </>
      )}
      <div className="hint">Then your chats open here, with their earlier messages.</div>
      <div className="buttons">
        <button type="button" onClick={() => void pick()}>Open Keys File…</button>
        <span className="git-gap" />
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </Box>
  );
}

/** On the computer that has the chats: what to do on the new one, then its question. */
export function Other({ link, login, onClose }: { link: Link | null; login: string; onClose: () => void }) {
  const { busy, problem, run } = useWork();
  useEffect(() => {
    void run(() => act({ do: "linkWait" }));
    return stop;
  }, []);
  if (link?.done) {
    return (
      <Box title={`${link.computer} is added`} onClose={onClose}>
        <div>All your chats are there now, with the messages you can read here. New messages reach both computers.</div>
        <div className="buttons"><button type="button" className="primary" autoFocus onClick={onClose}>Done</button></div>
      </Box>
    );
  }
  if (link?.digits) {
    return (
      <Box title={`Add ${link.computer}?`} onClose={onClose} onSubmit={() => void run(() => act({ do: "linkAdd" }))}>
        <div>Add it if it shows the same number:</div>
        <code className="chat-token big">{link.digits}</code>
        <div className={problem ? "error-text" : "hint"}>{problem || "It will read all your chats and write as you."}</div>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
        </div>
      </Box>
    );
  }
  return (
    <Box title="Use your chats on another computer" onClose={onClose}>
      <ol className="chat-steps">
        <li>On the other computer, sign in to GitHub in Brisa as @{login}.</li>
        <li>Open Chat there and choose Open My Chats from Another Computer.</li>
        <li>Come back here and confirm.</li>
      </ol>
      <div className={problem ? "error-text" : "hint"}>{problem || (link?.computer ? `Found ${link.computer}…` : "Waiting for the other computer…")}</div>
      <div className="buttons"><button type="button" autoFocus onClick={onClose}>Close</button></div>
    </Box>
  );
}

/** For when both computers are never on together, and as a backup. */
export function KeyFile({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [saved, setSaved] = useState("");
  const { busy, problem, run } = useWork();
  const ready = [...password].length >= 12 && password === again && !busy;
  const keep = async () => {
    const path = await save({ title: "Save Keys", defaultPath: "brisa-chat.keys", filters: KEYS });
    if (path && await run(() => act({ do: "saveKeys", path, password }))) setSaved(path);
  };
  return (
    <Box title={saved ? "Saved" : "Save keys to a file"} onClose={onClose} onSubmit={() => ready && void keep()}>
      {saved ? <div>Open {saved.split(/[\\/]/).at(-1)} in Brisa on the other computer and type the password.</div> : (
        <>
          <input autoFocus type="password" value={password} placeholder="Password, 12 characters or more" aria-label="Password" onChange={(e) => setPassword(e.target.value)} />
          <input type="password" value={again} placeholder="The same password again" aria-label="The same password again" onChange={(e) => setAgain(e.target.value)} />
          {problem && <div className="error-text">{problem}</div>}
          <div className="hint">Opens your chats on a computer without this one, also if this one breaks. Whoever has the file and the password can read your chats and write as you. Chats with disappearing messages are left out.</div>
        </>
      )}
      <div className="buttons">
        <button type="button" onClick={onClose}>{saved ? "Close" : "Cancel"}</button>
        {!saved && <button className="primary" disabled={!ready}>{busy ? "Saving…" : "Save…"}</button>}
      </div>
    </Box>
  );
}
