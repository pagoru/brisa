/** Who gets into the server: users with their groups, access keys, and the permissions that both use. */
import { useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { failure, said } from "@brisa/parts/database/format";
import { ask as confirm } from "@brisa/parts/dialog";
import { chevron } from "@brisa/parts/icons";
import * as admin from "./admin";
import type { Group, Key, Policy, User } from "./admin";
import type { Connection } from "./api";
import { many, when } from "./format";
import { password, type Who } from "./GiveAccess";
import { Can, PolicyField } from "./PolicyField";
import { describe, policyOf, slug, summary, wrongPolicy } from "./rights";
import { changed, fail, lockOf, useS3, useSide } from "./use";

export type Props = { c: Connection; narrow: boolean; onGive: (who: Who, bucket?: string) => void };

/** All that decides who may do what. */
const everything = (id: string) => Promise.all([admin.users(id), admin.groups(id), admin.keys(id), admin.policies(id), admin.uses(id)]).then(([users, groups, keys, policies, buckets]) => ({ users, groups, keys, policies: [...policies].sort((a, b) => Number(a.own) - Number(b.own)), buckets: buckets.map((b) => b.name) }));
export type All = Awaited<ReturnType<typeof everything>>;
export const useAccess = (c: Connection) => useS3(c.id, () => everything(c.id), ["access"]);
const named = (all: All, names: string[]) => all.policies.filter((p) => names.includes(p.name));
export const policiesOf = (all: All, u: User) => named(all, [...u.policies, ...all.groups.filter((g) => g.on && g.members.includes(u.name)).flatMap((g) => g.policies)]);
/** A key does what its user may, and its own policy only takes away. The admin has no user in the list, and may do all. */
export const policiesOfKey = (all: All, k: Key) => {
  if (k.policy !== null) return [{ name: "", text: k.policy, own: false }];
  const u = all.users.find((u) => u.name === k.user);
  return u ? policiesOf(all, u) : named(all, ["consoleAdmin"]);
};
/** What its user may, when the key has a policy of its own. */
export const limitsOfKey = (all: All, k: Key) => {
  const u = k.policy === null ? undefined : all.users.find((u) => u.name === k.user);
  return u && policiesOf(all, u).map((p) => p.text);
};
const DAY = 864e5;
const untilOf = (k: Key) => k.until === null ? "" : k.until < Date.now() ? "Ended" : k.until < Date.now() + 14 * DAY ? `Ends in ${many(Math.ceil((k.until - Date.now()) / DAY), "day")}` : `Until ${when(k.until).slice(0, 10)}`;
const act = (c: Connection, work: Promise<unknown>) => void work.then(() => changed(c.id), fail);
const sure = (text: string, title: string, okLabel: string) => confirm(text, { title, kind: "warning", okLabel });

/** A list with what one of them is at its side. In a narrow card, one or the other. */
export function Sides({ narrow, side, onBack, children }: { narrow: boolean; side?: ReactNode; onBack: () => void; children: ReactNode }) {
  const { style, splitter } = useSide();
  return (
    <div className="s3-split" style={style}>
      {!(narrow && side) && <div className={narrow ? "s3-admin s3-stack" : "s3-admin"}>{children}</div>}
      {side && !narrow && splitter}
      {side && <aside className={narrow ? "s3-side s3-only" : "s3-side"}>{narrow && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Back</button>}{side}</aside>}
    </div>
  );
}
const Off = ({ on }: { on: boolean }) => on ? null : <span className="s3-class">Off</span>;
export const Pick = ({ label, on, about, off, onChange }: { label: string; on: boolean; about?: string; off?: boolean; onChange: (on: boolean) => void }) => (
  <label className="krv-way s3-pick"><input type="checkbox" disabled={off} checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{label}{about && <span className="hint">{about}</span>}</span></label>
);
const swap = (all: string[], one: string, on: boolean) => on ? [...all, one] : all.filter((o) => o !== one);

export function Users({ c, narrow, onGive }: Props) {
  const { value: all, error } = useAccess(c);
  const [at, setAt] = useState<{ user?: string; group?: string }>({}), [ask, setAsk] = useState<"password" | "group">();
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!all) return <div className="db-note">Reading…</div>;
  const u = all.users.find((u) => u.name === at.user), g = all.groups.find((g) => g.name === at.group);
  const dropUser = async (u: User) => {
    const keys = all.keys.filter((k) => k.user === u.name).length;
    if (await sure(`Delete the user ${u.name}${keys ? `, with ${many(keys, "access key")}? What uses ${keys === 1 ? "it" : "them"} stops working` : ""}? Files stay.`.replace("working?", "working."), "Users", "Delete")) act(c, admin.removeUser(c.id, u.name));
  };
  const dropGroup = async (g: Group) => {
    if (await sure(`Delete the group ${g.name}? ${g.members.length ? `${many(g.members.length, "user")} lose what it allows. The users stay.` : "Nobody is in it."}`, "Groups", "Delete")) act(c, admin.removeGroup(c.id, g.name));
  };
  const side = u ? (
    <>
      <h4>{u.name}</h4>
      <p className="s3-words">{u.on ? summary(policiesOf(all, u)) : "It is off, so it cannot do anything."}</p>
      <div className="s3-acts">
        <button className="db-button" disabled={off} onClick={() => act(c, admin.setUser(c.id, u.name, { on: !u.on }))}>{u.on ? "Turn Off" : "Turn On"}</button>
        <button className="db-button" disabled={off} onClick={() => setAsk("password")}>New Password…</button>
        <button className="db-button" disabled={off} onClick={() => void dropUser(u)}>Delete…</button>
      </div>
      <h5>Permissions of its own</h5>
      {all.policies.map((p) => <Pick key={p.name} label={p.name} about={describe(p.text, p.name)} off={off} on={u.policies.includes(p.name)} onChange={(on) => act(c, admin.setUser(c.id, u.name, { policies: swap(u.policies, p.name, on) }))} />)}
      <h5>Groups</h5>
      {all.groups.map((g) => <Pick key={g.name} label={g.name} about={summary(named(all, g.policies))} off={off} on={u.groups.includes(g.name)} onChange={(on) => act(c, admin.setUser(c.id, u.name, { groups: swap(u.groups, g.name, on) }))} />)}
      <h5>In each bucket</h5>
      <Can policies={policiesOf(all, u).map((p) => p.text)} buckets={all.buckets} />
    </>
  ) : g ? (
    <>
      <h4>{g.name}</h4>
      <p className="s3-words">{g.on ? `Everyone in it: ${summary(named(all, g.policies))}` : "It is off, so it gives nothing to its users."}</p>
      <div className="s3-acts">
        <button className="db-button" disabled={off} onClick={() => act(c, admin.setGroup(c.id, g.name, { on: !g.on }))}>{g.on ? "Turn Off" : "Turn On"}</button>
        <button className="db-button" disabled={off} onClick={() => void dropGroup(g)}>Delete…</button>
      </div>
      <h5>Who is in it</h5>
      {all.users.map((u) => <Pick key={u.name} label={u.name} off={off} on={g.members.includes(u.name)} onChange={(on) => act(c, admin.setGroup(c.id, g.name, { members: swap(g.members, u.name, on) }))} />)}
      <h5>What it allows</h5>
      {all.policies.map((p) => <Pick key={p.name} label={p.name} about={describe(p.text, p.name)} off={off} on={g.policies.includes(p.name)} onChange={(on) => act(c, admin.setGroup(c.id, g.name, { policies: swap(g.policies, p.name, on) }))} />)}
    </>
  ) : undefined;
  return (
    <>
      <Sides narrow={narrow} side={side} onBack={() => setAt({})}>
        <Head title="Users" about="People or programs that sign in with a name and a password. A new user can do nothing until a permission or a group says so."><button className="db-button main" disabled={off} onClick={() => onGive("person")}>New User…</button></Head>
        <table className="s3-table"><thead><tr><th>Name</th><th>What they can do</th><th>Groups</th></tr></thead><tbody>
          {all.users.map((o) => <Tr key={o.name} on={o === u} onClick={() => setAt({ user: o.name })}><td><b>{o.name}</b> <Off on={o.on} /></td><td>{summary(policiesOf(all, o))}</td><td>{o.groups.join(", ") || "–"}</td></Tr>)}
        </tbody></table>
        <Head title="Groups" about="Users who may do the same. Change the group, and all of them change."><button className="db-button" disabled={off} onClick={() => setAsk("group")}>New Group…</button></Head>
        <table className="s3-table"><thead><tr><th>Name</th><th>What it allows</th><th>Users</th></tr></thead><tbody>
          {all.groups.map((o) => <Tr key={o.name} on={o === g} onClick={() => setAt({ group: o.name })}><td><b>{o.name}</b> <Off on={o.on} /></td><td>{summary(named(all, o.policies))}</td><td>{o.members.length}</td></Tr>)}
        </tbody></table>
        <p className="hint">The admin of the server is not in the list. Its name and password are in the variables that the server starts with.</p>
      </Sides>
      {ask === "password" && u && <Ask title={`New password for ${u.name}`} label="Password" first={password()} about="The old one stops working at once. Its access keys go on." ok="Set Password" wrong={(t) => t.length < 8 ? "At least 8 letters." : ""} onClose={() => setAsk(undefined)} onDone={(secret) => admin.setUser(c.id, u.name, { secret })} />}
      {ask === "group" && <Ask title="New group" label="Name" first="" about="Choose who is in it and what it allows after that." ok="Create" wrong={(t) => all.groups.some((g) => g.name === t) ? "There is a group with that name." : t ? "" : "It needs a name."} onClose={() => setAsk(undefined)} onDone={(name) => admin.setGroup(c.id, name, { on: true, members: [], policies: [] }).then(() => (setAt({ group: name }), changed(c.id)))} />}
    </>
  );
}

export function Keys({ c, narrow, onGive }: Props) {
  const { value: all, error } = useAccess(c);
  const [at, setAt] = useState(""), [editing, setEditing] = useState(false);
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!all) return <div className="db-note">Reading…</div>;
  const k = all.keys.find((k) => k.id === at);
  const set = (part: Parameters<typeof admin.setKey>[2]) => act(c, admin.setKey(c.id, k!.id, part));
  const drop = async () => { if (await sure(`Delete the key ${k!.name}? What uses it stops working at once.`, "Access keys", "Delete")) act(c, admin.removeKey(c.id, k!.id)); };
  const side = k && (
    <>
      <h4>{k.name || k.id}</h4>
      <p className="s3-words">{k.on ? summary(policiesOfKey(all, k)) : "It is off, so it cannot do anything."}</p>
      <div className="s3-acts">
        <button className="db-button" disabled={off} onClick={() => setEditing(true)}>Change…</button>
        <button className="db-button" disabled={off} onClick={() => set({ on: !k.on })}>{k.on ? "Turn Off" : "Turn On"}</button>
        <button className="db-button" disabled={off} onClick={() => void drop()}>Delete…</button>
      </div>
      <div className="s3-line"><span>Key</span><code>{k.id}</code></div>
      <div className="s3-line"><span>Belongs to</span><span>{k.user}</span></div>
      <div className="s3-line"><span>Ends</span><select aria-label="Ends" disabled={off} value="" onChange={(e) => set({ until: Number(e.target.value) ? Date.now() + Number(e.target.value) * DAY : null })}><option value="" disabled>{k.until === null ? "Never" : when(k.until).slice(0, 10)}</option><option value="7">In a week</option><option value="30">In 30 days</option><option value="365">In a year</option><option value="0">Never</option></select></div>
      <div className="s3-line"><span>Description</span><input key={k.id + k.about} aria-label="Description" disabled={off} defaultValue={k.about} onBlur={(e) => e.target.value.trim() !== k.about && set({ about: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></div>
      <p className="hint">{k.policy === null ? `It can do all that ${k.user} can.` : all.users.some((u) => u.name === k.user) ? `Never more than ${k.user} can do: what that user loses, the key loses too.` : "It belongs to the admin of the server, but can only do this."}</p>
      <h5>In each bucket</h5>
      <Can policies={policiesOfKey(all, k).map((p) => p.text)} limits={limitsOfKey(all, k)} buckets={all.buckets} />
    </>
  );
  return (
    <>
      <Sides narrow={narrow} side={side} onBack={() => setAt("")}>
        <Head title="Access keys" about="What apps use to get in, also called tokens. Give each app its own, so you can take one away without breaking the others."><button className="db-button main" disabled={off} onClick={() => onGive("app")}>New Key…</button></Head>
        <table className="s3-table"><thead><tr><th>Name</th><th>What it can do</th><th>Ends</th></tr></thead><tbody>
          {all.keys.map((o) => <Tr key={o.id} on={o === k} onClick={() => setAt(o.id)}><td><b>{o.name || o.id}</b> <Off on={o.on} />{o.about && <span className="hint s3-about">{o.about}</span>}</td><td>{summary(policiesOfKey(all, o))}</td><td className={o.until !== null && o.until < Date.now() + 14 * DAY ? "s3-soon" : ""}>{untilOf(o) || "Never"}</td></Tr>)}
        </tbody></table>
        {!all.keys.length && <p className="hint">No keys yet.</p>}
      </Sides>
      {editing && k && <PolicyDialog title={`What ${k.name || k.id} can do`} text={k.policy ?? policyOf([])} buckets={all.buckets} onClose={() => setEditing(false)} onDone={(_, policy) => admin.setKey(c.id, k.id, { policy }).then(() => changed(c.id))} />}
    </>
  );
}

export function Permissions({ c, narrow }: Props) {
  const { value: all, error } = useAccess(c);
  const [at, setAt] = useState(""), [editing, setEditing] = useState<Partial<Policy>>();
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!all) return <div className="db-note">Reading…</div>;
  const p = all.policies.find((p) => p.name === at);
  const usedBy = (p: Policy) => [...all.users.filter((u) => u.policies.includes(p.name)).map((u) => u.name), ...all.groups.filter((g) => g.policies.includes(p.name)).map((g) => `the group ${g.name}`)];
  const drop = async () => { if (await sure(`Delete the permission ${p!.name}? Nobody uses it.`, "Permissions", "Delete")) act(c, admin.removePolicy(c.id, p!.name)); };
  const side = p && (
    <>
      <h4>{p.name}</h4>
      <p className="s3-words">{describe(p.text, p.name)}</p>
      <div className="s3-acts">
        {!p.own && <button className="db-button" disabled={off} onClick={() => setEditing(p)}>Change…</button>}
        <button className="db-button" disabled={off} onClick={() => setEditing({ text: p.text })}>Copy to a New One…</button>
        {!p.own && <button className="db-button" disabled={off || usedBy(p).length > 0} title={usedBy(p).length ? "Somebody uses it. Take it away from them first." : undefined} onClick={() => void drop()}>Delete…</button>}
      </div>
      <div className="s3-line"><span>Used by</span><span>{usedBy(p).join(", ") || "Nobody"}</span></div>
      {p.own && <p className="hint">It comes with the server, so it stays as it is.</p>}
      <h5>In each bucket</h5>
      <Can policies={[p.text]} buckets={all.buckets} />
      <h5>As the server keeps it</h5>
      <pre className="s3-pre">{p.text}</pre>
    </>
  );
  return (
    <>
      <Sides narrow={narrow} side={side} onBack={() => setAt("")}>
        <Head title="Permissions" about="Each one says what may be done, and where. Give it to users or groups. The server calls them policies."><button className="db-button main" disabled={off} onClick={() => setEditing({})}>New Permission…</button></Head>
        <table className="s3-table"><thead><tr><th>Name</th><th>What it allows</th><th>Used by</th></tr></thead><tbody>
          {all.policies.map((o) => <Tr key={o.name} on={o === p} onClick={() => setAt(o.name)}><td><b>{o.name}</b> {o.own && <span className="s3-class">Built in</span>}</td><td>{describe(o.text, o.name)}</td><td>{usedBy(o).length || "–"}</td></Tr>)}
        </tbody></table>
      </Sides>
      {editing && <PolicyDialog title={editing.name ? `Change ${editing.name}` : "New permission"} name={editing.name ?? ""} taken={all.policies.map((p) => p.name)} text={editing.text ?? policyOf([])} buckets={all.buckets} note={editing.name && usedBy(editing as Policy).length ? `It changes at once for ${usedBy(editing as Policy).join(", ")}.` : ""} onClose={() => setEditing(undefined)} onDone={(name, text) => admin.setPolicy(c.id, name, text).then(() => (setAt(name), changed(c.id)))} />}
    </>
  );
}

export const Head = ({ title, about, children }: { title: string; about: string; children?: ReactNode }) => <div className="s3-head"><div><h4>{title}</h4><p className="hint">{about}</p></div>{children}</div>;
export const Tr = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <tr tabIndex={0} aria-selected={on} onClick={onClick} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onClick())}>{children}</tr>
);

function Ask({ title, label, first, about, ok, wrong, onClose, onDone }: { title: string; label: string; first: string; about: string; ok: string; wrong: (text: string) => string; onClose: () => void; onDone: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState(first), [error, setError] = useState("");
  const start = (e: FormEvent) => {
    e.preventDefault();
    const why = wrong(text.trim());
    if (why) return setError(why);
    onDone(text.trim()).then(onClose, (e) => setError(said(failure(e))));
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={start}>
        <strong>{title}</strong>
        <label>{label} <input autoFocus value={text} spellCheck={false} onChange={(e) => (setText(e.target.value), setError(""))} /></label>
        <span className="hint">{about}</span>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons"><button type="button" onClick={onClose}>Cancel</button>{label === "Password" && <button type="button" onClick={() => void navigator.clipboard.writeText(text)}>Copy</button>}<button className="primary">{ok}</button></div>
      </form>
    </div>,
    document.body,
  );
}

/** Without `name` it is the permission of a key, which has none. */
function PolicyDialog({ title, name: old, taken = [], text: first, buckets, note, onClose, onDone }: { title: string; name?: string; taken?: string[]; text: string; buckets: string[]; note?: string; onClose: () => void; onDone: (name: string, text: string) => Promise<unknown> }) {
  const [name, setName] = useState(old ?? ""), [text, setText] = useState(first), [error, setError] = useState("");
  const start = (e: FormEvent) => {
    e.preventDefault();
    const why = old === "" && !slug(name) ? "Give it a name that says what it is for, such as look-invoices." : old === "" && taken.includes(name.trim()) ? "There is one with that name." : wrongPolicy(text);
    if (why) return setError(why);
    onDone(name.trim(), text).then(onClose, (e) => setError(said(failure(e))));
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog s3-wide" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={start}>
        <strong>{title}</strong>
        {old === "" && <label>Name <input autoFocus value={name} spellCheck={false} placeholder="look-invoices" onChange={(e) => (setName(e.target.value.replace(/\s/g, "-")), setError(""))} /></label>}
        <PolicyField text={text} buckets={buckets} onChange={(t) => (setText(t), setError(""))} />
        {note && <span className="hint">{note}</span>}
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons"><button type="button" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </div>,
    document.body,
  );
}
