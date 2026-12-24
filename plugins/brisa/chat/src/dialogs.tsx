/** The dialogs about a chat and its people. Another computer has its own file: computers.tsx. */
import { useRef, useState } from "react";
import { githubMark, icons } from "@brisa/parts/icons";
import { RepoList, useRepos } from "@brisa/parts/RepoList";
import type { GithubRepo } from "@brisa/parts/backend";
import type { Chat, Profile } from "@brisa/parts/chat/api";
import { lastHere, lasts, refused } from "./format";
import { Box, DaysField, Face, Person, Tag, useWork } from "./parts";
import { act, showOne } from "@brisa/parts/chat/store";

type Props = { chat: Chat; onClose: () => void };

const TONES = [255, 295, 350, 25, 60, 150, 200];

/** A picture as a small square, so it travels like a message. */
async function shrink(file: File) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 96, 96);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function ProfileBox({ profile, login, onClose }: { profile: Profile; login: string; onClose: () => void }) {
  const [draft, setDraft] = useState(profile);
  const { busy, problem, setProblem, run } = useWork();
  const file = useRef<HTMLInputElement>(null);
  const set = (change: Partial<Profile>) => setDraft((now) => ({ ...now, ...change }));
  const ready = !!draft.name.trim() && !!draft.computer.trim() && !busy;
  const save = () => run(() => act({ do: "profile", profile: { ...draft, name: draft.name.trim(), computer: draft.computer.trim() } })).then((done) => done && onClose());
  return (
    <Box title="Your profile" onClose={onClose} onSubmit={() => ready && void save()}>
      <div className="chat-profile">
        <Face {...draft} />
        <div>
          <button type="button" onClick={() => file.current!.click()}>{draft.picture ? "Change Picture…" : "Add Picture…"}</button>
          {draft.picture && <button type="button" onClick={() => set({ picture: "" })}>Remove</button>}
          {!draft.picture && (
            <div className="chat-tones" role="radiogroup" aria-label="Color">
              {TONES.map((tone, i) => <button key={tone} type="button" role="radio" aria-checked={tone === draft.tone} aria-label={`Color ${i + 1}`} style={{ background: `oklch(0.6 0.14 ${tone})` }} onClick={() => set({ tone })} />)}
            </div>
          )}
        </div>
      </div>
      <input ref={file} hidden type="file" accept="image/*" onChange={(e) => {
        const picked = e.target.files?.[0];
        e.target.value = "";
        if (picked) shrink(picked).then((picture) => { set({ picture }); setProblem(""); }, () => setProblem("This file is not a picture."));
      }} />
      <label className="chat-field">Name<input autoFocus maxLength={40} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label className="chat-field">This computer<input maxLength={40} value={draft.computer} onChange={(e) => set({ computer: e.target.value })} /></label>
      <div className="chat-field">GitHub<span className="chat-github">{githubMark}@{login} <span className="hint">from Settings &gt; GitHub</span></span></div>
      <label className="chat-field">Online<span className="chat-github"><input type="checkbox" checked={draft.online} onChange={(e) => set({ online: e.target.checked })} />Show when I have Brisa open</span></label>
      {problem ? <div className="error-text">{problem}</div> : <div className="hint">The same in all your chats and computers. GitHub cannot see your name or picture.</div>}
      <div className="buttons">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!ready}>Save</button>
      </div>
    </Box>
  );
}

export function Invite({ chat, onClose }: Props) {
  const [login, setLogin] = useState("");
  const { busy, problem, setProblem, run } = useWork();
  const wanted = login.trim().replace(/^@/, "");
  // While the invitation is on its way, the account is already on the list.
  const wrong = busy ? "" : refused(wanted, chat) || problem;
  const invite = () => run(() => act({ do: "invite", chat: chat.id, login: wanted })).then((done) => done && setLogin(""));
  return (
    <Box title={`Invite to ${chat.name}`} onClose={onClose} onSubmit={() => wanted && !wrong && void invite()}>
      <input autoFocus value={login} placeholder="GitHub username" aria-label="GitHub username" spellCheck={false} autoCapitalize="off" autoComplete="off" onChange={(e) => { setLogin(e.target.value); setProblem(""); }} />
      <div className={wrong ? "error-text" : "hint"}>{wrong || `Brisa gives the account access to ${chat.repo}. The person sees the invitation in their Chat card and joins with one click.`}</div>
      <Invited chat={chat} />
      <div className="buttons">
        <button type="button" onClick={onClose}>Close</button>
        <button className="primary" disabled={!wanted || !!wrong || busy}>{busy ? "Inviting…" : "Invite"}</button>
      </div>
    </Box>
  );
}

function Invited({ chat }: { chat: Chat }) {
  const { busy, problem, run } = useWork();
  return (
    <>
      {chat.invited.map((login) => (
        <div className="chat-member" key={login}>
          {githubMark}<div><b>@{login}</b><div className="hint">Invited, has not joined yet</div></div>
          {chat.owner && <button type="button" disabled={busy} onClick={() => void run(() => act({ do: "uninvite", chat: chat.id, login }))}>Cancel Invitation</button>}
        </div>
      ))}
      {problem && <div className="error-text">{problem}</div>}
    </>
  );
}

export function Members({ chat, onClose, onProfile }: Props & { onProfile: () => void }) {
  const [leaving, setLeaving] = useState<{ id: string; name: string }>();
  const { busy, problem, run } = useWork();
  return (
    <Box title={`People in ${chat.name}`} onClose={onClose}>
      {chat.members.map((m) => (
        <div className="chat-member" key={m.id}>
          <Person member={m} />
          <div>
            <b>{m.name}{m.me && " (you)"}</b>{m.owner && <span className="hint"> owner</span>} <Tag login={m.login} />
            <div className="hint">{[m.online ? "Online" : m.seen ? `Last here ${lastHere(m.seen)}` : "Offline", ...m.computers].join(", ")}</div>
          </div>
          {m.me ? <button type="button" onClick={onProfile}>Edit…</button> : chat.owner ? <button type="button" onClick={() => setLeaving(m)}>Remove…</button> : <span />}
        </div>
      ))}
      <Invited chat={chat} />
      {leaving && (
        <div className="git-stopped">
          <span>Remove <b>{leaving.name}</b>? The chat gets a new key, so {leaving.name} cannot read what comes next. Brisa also takes away their access to {chat.repo}, unless they are in another of its chats. What {leaving.name} already received stays with them.</span>
          <button type="button" className="primary" disabled={busy} onClick={() => void run(() => act({ do: "remove", chat: chat.id, id: leaving.id })).then((done) => done && setLeaving(undefined))}>Remove</button>
          <button type="button" onClick={() => setLeaving(undefined)}>Cancel</button>
        </div>
      )}
      {problem && <div className="error-text">{problem}</div>}
      <div className="buttons"><button type="button" autoFocus onClick={onClose}>Close</button></div>
    </Box>
  );
}

export function Days({ chat, onClose }: Props) {
  const [days, setDays] = useState(chat.days);
  const { busy, problem, run } = useWork();
  const shorter = days > 0 && (chat.days === 0 || days < chat.days);
  const save = () => (days === chat.days ? onClose() : void run(() => act({ do: "days", chat: chat.id, days })).then((done) => done && onClose()));
  return (
    <Box title="Disappearing messages" onClose={onClose} onSubmit={() => chat.owner && save()}>
      {chat.owner ? <DaysField value={days} onChange={setDays} /> : <div>{chat.days ? `Messages disappear after ${lasts(chat.days)}.` : "Messages do not disappear."} Only the chat's owner can change it.</div>}
      <div className="hint">
        {days === 0 ? "New messages stay. Those already sent keep their time." : `${lasts(days)} after a message is sent, every Brisa in the chat deletes the key that opens it.`}
        {shorter && " Older messages disappear now."} Someone can still copy a message while it is there.
      </div>
      {problem && <div className="error-text">{problem}</div>}
      <div className="buttons">
        <button type="button" onClick={onClose}>{chat.owner ? "Cancel" : "Close"}</button>
        {chat.owner && <button className="primary" autoFocus disabled={busy}>Save</button>}
      </div>
    </Box>
  );
}

export function New({ login, onClose, onCreated }: { login: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  /** Unset is the one that Brisa makes. */
  const [picked, setPicked] = useState<GithubRepo>();
  const [fits, setFits] = useState("");
  const [checking, setChecking] = useState(false);
  const [days, setDays] = useState(3);
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState("");
  const { repos, why } = useRepos(picking);
  const { busy, problem, setProblem, run } = useWork();
  const asked = useRef(0);

  const pick = (repo?: GithubRepo) => {
    const number = ++asked.current;
    setPicked(repo);
    setPicking(false);
    setFilter("");
    setFits("");
    setProblem("");
    setChecking(!!repo);
    if (repo) {
      act({ do: "suits", repo: repo.nameWithOwner })
        .catch((e: Error) => number === asked.current && setFits(e.message))
        .finally(() => number === asked.current && setChecking(false));
    }
  };
  const wrong = fits || problem;
  const ready = !!name.trim() && !fits && !checking && !picking && !busy;
  const create = () => run(async () => {
    const id = await act({ do: "create", name: name.trim(), repo: picked?.nameWithOwner, days });
    if (id) showOne(id);
  }).then((done) => done && onCreated());
  return (
    <Box wide title="New chat" onClose={onClose} onSubmit={() => ready && void create()}>
      <input autoFocus value={name} maxLength={60} placeholder="Name" aria-label="Name" onChange={(e) => setName(e.target.value)} />
      {!picking && (
        <div className="chat-repo">
          {githubMark}
          <div>
            <b>{picked?.nameWithOwner ?? `${login}/brisa-chat`}</b>
            <div className={wrong ? "error-text" : "hint"}>{wrong || (checking ? "Checking that it is private and empty…" : "Private, and empty except for its README.")}</div>
          </div>
          <button type="button" onClick={() => setPicking(true)}>Change…</button>
        </div>
      )}
      {!picking && <DaysField value={days} onChange={setDays} />}
      {picking && (
        <div className="new-project chat-repos">
          <input autoFocus value={filter} placeholder="Search your repositories" aria-label="Repository" onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          <RepoList repos={repos} why={why || "No repository matches."} filter={filter} onPick={pick} />
          <button type="button" onClick={() => pick()}>{icons.plus} Use {login}/brisa-chat</button>
        </div>
      )}
      <div className="buttons">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!ready}>{busy ? "Creating…" : "Create"}</button>
      </div>
    </Box>
  );
}
