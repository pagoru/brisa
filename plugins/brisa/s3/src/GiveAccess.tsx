/** The easy way to let somebody in: who, where and what, in plain words. It makes the key or the user, and its permission. */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { failure, said } from "@brisa/parts/database/format";
import { useProject } from "@brisa/parts/project";
import { addKey, addUser, info, policies, setPolicy, toEnv, uses } from "./admin";
import type { Connection } from "./api";
import { when } from "./format";
import { nameFor, policyOf, recipes, samePolicy, slug, wordsOf, type Grant } from "./rights";
import { changed, useS3 } from "./use";

export type Who = "app" | "person";
const WHO: Record<Who, [string, string]> = {
  app: ["An app or a script", "Gets an access key: a name and a secret for its .env file."],
  person: ["A person", "Gets a user and a password, for the server’s web page or for their own tools."],
};
const TIMES: Record<string, string> = { "0": "Until I remove it", "7": "A week", "30": "30 days", "90": "90 days", "365": "A year" };
export const password = () => {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint32Array(20))].map((n) => letters[n % letters.length]).join("");
};

export function GiveAccess({ c, who: first, bucket, onClose }: { c: Connection; who: Who; bucket?: string; onClose: () => void }) {
  const { root } = useProject();
  const { value: all } = useS3(c.id, () => Promise.all([info(c.id), uses(c.id), policies(c.id)]));
  const [who, setWho] = useState(first), [name, setName] = useState(""), [secret, setSecret] = useState(password);
  const [where, setWhere] = useState<string[]>(bucket ? [bucket] : []), [folder, setFolder] = useState("");
  const [recipe, setRecipe] = useState(recipes[0]), [days, setDays] = useState("0"), [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [made, setMade] = useState<{ key: string; secret: string; until: number | null }>();
  const [did, setDid] = useState("");
  const every = where.includes("*");
  const grants = useMemo<Grant[]>(() => where.map((bucket) => ({ bucket, folder: where.length === 1 && folder.trim() ? `${folder.trim().replace(/^\/+|\/+$/g, "")}/` : "", read: recipe.read, write: recipe.write, remove: recipe.remove })), [where, folder, recipe]);
  const words = grants.length ? `${wordsOf(grants)}${every ? "" : " Nothing anywhere else."}` : "", id = who === "app" ? slug(name) : name.trim();
  const replaces = all?.[1].filter((b) => !b.versions && (every || where.includes(b.name))).map((b) => b.name) ?? [];
  const pick = (b: string) => setWhere(b === "*" ? (every ? [] : ["*"]) : where.includes(b) ? where.filter((o) => o !== b) : [...where.filter((o) => o !== "*"), b]);
  useEffect(() => setError(""), [who, name, where, folder, recipe]);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!all) return;
    if (!id) return setError(who === "app" ? "Give it a name that starts with a letter, so you know later what the key is for." : "Give the person a name.");
    if (!grants.length) return setError("Choose at least one bucket.");
    setBusy(true);
    try {
      const text = policyOf(grants), until = Number(days) ? Date.now() + Number(days) * 864e5 : null;
      if (who === "app") {
        const key = await addKey(c.id, { user: all[0].admin, name: id, about: about.trim(), until, policy: text });
        setMade({ key: key.id, secret: key.secret, until });
      } else {
        // The same permission is not made twice.
        const same = all[2].find((p) => samePolicy(p.text, text));
        let policy = same?.name ?? nameFor(grants);
        for (let i = 2; !same && all[2].some((p) => p.name === policy); i++) policy = `${nameFor(grants)}-${i}`;
        if (!same) await setPolicy(c.id, policy, text);
        await addUser(c.id, id, secret, [policy]);
        setMade({ key: id, secret, until: null });
      }
      changed(c.id);
    } catch (e) {
      setError(said(failure(e)));
    }
    setBusy(false);
  };
  if (!all) return null;
  // The variables that the panel itself reads stay as they are.
  const before = c.signIn === "env" && c.keyName.startsWith("S3_") ? `${id.toUpperCase().replace(/-/g, "_")}_S3_` : "S3_";
  const env = made && { [`${before}ENDPOINT`]: c.endpoint, [`${before}REGION`]: all[0].region || c.region, ...(!every && where.length === 1 && { [`${before}BUCKET`]: where[0] }), [`${before}ACCESS_KEY_ID`]: made.key, [`${before}SECRET_ACCESS_KEY`]: made.secret };
  const lines = env ? Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") : "";
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => setDid(what));
  const login = made ? `Address: ${c.endpoint}\nUser: ${made.key}\nPassword: ${made.secret}` : "";
  const save = () => void toEnv(root, env!).then(() => setDid("env"), (e) => setError(said(failure(e))));
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !made && onClose()}>
      <form className="dialog krv-dialog s3-wide" onKeyDown={(e) => e.key === "Escape" && !made && onClose()} onSubmit={made ? (e) => (e.preventDefault(), onClose()) : start}>
        {made ? (
          <>
            <strong>{id} is ready</strong>
            <p className="s3-words">{words}{made.until && ` It stops working on ${when(made.until).slice(0, 10)}.`}</p>
            <textarea readOnly rows={who === "app" ? 5 : 3} aria-label={who === "app" ? "Variables" : "Sign-in"} value={who === "app" ? lines : login} onFocus={(e) => e.currentTarget.select()} />
            <span className="hint"><b>Copy the {who === "app" ? "secret" : "password"} now.</b> The server never shows it again. {who === "app" ? "If it is lost, make another key and remove this one." : "If it is lost, set another one."}</span>
            {error && <div className="db-error krv-error">{error}</div>}
            <div className="buttons">
              {who === "app" ? <><button type="button" disabled={did === "env"} onClick={save}>{did === "env" ? "Added to .env" : "Add to .env"}</button><button type="button" onClick={() => copy(lines, "copy")}>{did === "copy" ? "Copied" : "Copy"}</button></> : <button type="button" onClick={() => copy(login, "copy")}>{did === "copy" ? "Copied" : "Copy"}</button>}
              <button className="primary">Done</button>
            </div>
          </>
        ) : (
          <>
            <strong>Give access to {c.name}</strong>
            <fieldset><legend>1. Who is it for?</legend>
              <div className="s3-recipes" role="radiogroup" aria-label="Who is it for?">{(Object.keys(WHO) as Who[]).map((w) => <button key={w} type="button" role="radio" aria-checked={who === w} onClick={() => setWho(w)}><b>{WHO[w][0]}</b><span className="hint">{WHO[w][1]}</span></button>)}</div>
              <label>Name <input autoFocus value={name} spellCheck={false} placeholder={who === "app" ? "shop-website" : "ana"} onChange={(e) => setName(e.target.value)} /></label>
              {who === "app" && name && id !== name && <span className="hint">It is saved as <code>{id || "…"}</code>.</span>}
              {who === "person" && <label>Password <span className="s3-pair"><input value={secret} spellCheck={false} minLength={8} required onChange={(e) => setSecret(e.target.value)} /><button type="button" className="db-button" onClick={() => setSecret(password())}>Another</button></span></label>}
            </fieldset>
            <fieldset><legend>2. Which files?</legend>
              <div className="s3-chips">
                {all[1].map((b) => <button key={b.name} type="button" aria-pressed={where.includes(b.name)} onClick={() => pick(b.name)}>{b.name}</button>)}
                <button type="button" aria-pressed={every} onClick={() => pick("*")}>Every bucket, new ones too</button>
              </div>
              {where.length === 1 && !every && <label>Folder <input value={folder} spellCheck={false} placeholder="All of the bucket" onChange={(e) => setFolder(e.target.value)} /></label>}
            </fieldset>
            <fieldset><legend>3. What may {who === "app" ? "it" : "they"} do?</legend>
              <div className="s3-recipes" role="radiogroup" aria-label="What is allowed?">{recipes.map((r) => <button key={r.id} type="button" role="radio" aria-checked={r === recipe} onClick={() => setRecipe(r)}><b>{r.name}</b><span className="hint">{r.about}</span></button>)}</div>
              {who === "app" && <label>Works <select value={days} onChange={(e) => setDays(e.target.value)}>{Object.entries(TIMES).map(([d, label]) => <option key={d} value={d}>{label}</option>)}</select></label>}
              {who === "app" && <label>Description <input value={about} placeholder="What it is for, such as: pictures of the web shop" onChange={(e) => setAbout(e.target.value)} /></label>}
            </fieldset>
            <p className="s3-words">{words ? <><b>{id || (who === "app" ? "The app" : "The person")}</b>{` ${words[0].toLowerCase()}${words.slice(1)}`}</> : "Choose the files to see here what it allows."}</p>
            {recipe.write && !recipe.remove && replaces.length > 0 && <span className="hint">A new file with the same name still replaces the old one. To keep both, turn on old versions in {every ? "each bucket" : replaces.join(" and ")}, in its Bucket tab.</span>}
            {error && <div className="db-error krv-error">{error}</div>}
            <div className="buttons"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? "Creating…" : who === "app" ? "Create Key" : "Create User"}</button></div>
          </>
        )}
      </form>
    </div>,
    document.body,
  );
}
