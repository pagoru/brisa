/** The same chats on another computer of the same person: once both show the same number, or with a file. See docs/chat-computers.md. */
import { open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { Box, useWork } from "./parts";
import { act } from "@brisa/parts/chat/store";

const KEYS = [{ name: "Chat keys", extensions: ["keys"] }];

/** Nothing to do here: the other computer asks by itself. */
export function Other({ login, onFile, onClose }: { login: string; onFile: () => void; onClose: () => void }) {
  return (
    <Box title="Your chats on another computer" onClose={onClose}>
      <div>Sign in to GitHub in Brisa there as @{login} and open Chat. Both computers will show a number. Once you confirm it here, your chats arrive there with the messages that you can still read.</div>
      <div className="hint">Whoever can sign in to your GitHub account can get them this way. This computer tells you when another one did.</div>
      <div className="buttons">
        <button type="button" onClick={onFile}>Save Keys to a File…</button>
        <span className="git-gap" />
        <button type="button" className="primary" autoFocus onClick={onClose}>OK</button>
      </div>
    </Box>
  );
}

export const pickKeys = () => open({ title: "Open Keys File", filters: KEYS });

/** On a new computer, when the other one is gone. */
export function OpenKeys({ file, onClose }: { file: string; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const { busy, problem, run } = useWork();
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

/** A backup, for when no other computer has the chats. */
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
