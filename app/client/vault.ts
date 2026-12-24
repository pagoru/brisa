// The passwords of what Brisa encrypts (app/core/src/vault.rs): its file for secrets, and the keys that travel with
// settings sync. Asked for in a popup when something needs them, once until the app stops. See docs/secrets.md.
import { invoke } from "./invoke";

type Words = { command: string; label: string; open: string; create: string; openText: string; createText: string };
const PLACES = {
  vault: {
    command: "vault_unlock",
    label: "Master password",
    open: "Unlock saved passwords",
    create: "Create the encrypted file",
    openText: "Type the master password of Brisa’s encrypted file. It is asked for once, until you close Brisa.",
    createText: "Choose a master password. It opens everything Brisa saves encrypted, and is asked for once each time you run Brisa. It is not saved anywhere: if you forget it, the passwords in the file are lost.",
  },
  syncedKeys: {
    command: "s3_unlock",
    label: "Password of the synced keys",
    open: "Unlock synced S3 keys",
    create: "Choose a password for synced keys",
    openText: "Type the password that you chose for synced keys, maybe on another computer. It is asked for once, until you close Brisa.",
    createText: "Your S3 keys go to the repository of settings sync encrypted with it, so choose a long one that you use nowhere else. Your other computers ask for it. It is not saved anywhere: if you forget it, type the keys again.",
  },
} satisfies Record<string, Words>;

/** What a command fails with while the secrets are closed, or do not exist yet. */
type Locked = { kind: keyof typeof PLACES; exists: boolean };
const locked = (e: unknown): e is Locked => !!e && typeof e === "object" && String((e as Locked).kind) in PLACES;

/** Runs something that may need the secrets, again once they are open. Closing the popup fails with `cancelled`. */
export async function withVault<T>(run: () => Promise<T>, unlock = askOnce): Promise<T> {
  for (;;) {
    try {
      return await run();
    } catch (e) {
      if (!locked(e)) throw e;
      if (!await unlock(e.exists, e.kind)) throw { kind: "cancelled" };
    }
  }
}

const asking = new Map<Locked["kind"], Promise<boolean>>();
/** Several cards may need it at the same time: one popup answers all. */
function askOnce(exists: boolean, kind: Locked["kind"]) {
  const now = asking.get(kind) ?? popup(exists, PLACES[kind]).finally(() => asking.delete(kind));
  asking.set(kind, now);
  return now;
}

/** What is wrong with a new password, if anything. */
export function refused(password: string, again: string) {
  if (!password) return "Type a password.";
  return password === again ? "" : "The passwords are not the same.";
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** True once they are open. */
function popup(exists: boolean, words: Words): Promise<boolean> {
  return new Promise((resolve) => {
    const previous = document.activeElement as HTMLElement | null;
    const backdrop = make("div", "app-dialog-backdrop");
    const box = make("form", "app-dialog app-dialog-form");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const name = exists ? words.open : words.create;
    box.setAttribute("aria-label", name);

    const field = (label: string) => {
      const input = make("input", "");
      input.type = "password";
      input.autocomplete = "off";
      const row = make("label", "", label);
      row.append(input);
      return { row, input };
    };
    const password = field(words.label);
    const again = field("Repeat it");
    const trouble = make("div", "app-dialog-trouble");
    trouble.setAttribute("role", "alert");
    const buttons = make("div", "app-dialog-buttons");
    const cancel = make("button", "", "Cancel");
    cancel.type = "button";
    const ok = make("button", "primary", exists ? "Unlock" : "Create");
    buttons.append(cancel, ok);
    box.append(
      make("div", "app-dialog-title", name),
      make("div", "app-dialog-text", exists ? words.openText : words.createText),
      password.row,
      ...(exists ? [] : [again.row]),
      trouble,
      buttons,
    );

    const done = (open: boolean) => {
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      previous?.focus?.();
      resolve(open);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done(false);
      } else if (e.key === "Tab") {
        // The focus stays in the popup.
        const all = [...box.querySelectorAll<HTMLElement>("input, button:enabled")];
        const at = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        e.stopPropagation();
        all[(at + (e.shiftKey ? all.length - 1 : 1) + (at < 0 && e.shiftKey ? 1 : 0)) % all.length].focus();
      }
    };
    cancel.onclick = () => done(false);
    box.onsubmit = async (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      trouble.textContent = exists ? "" : refused(password.input.value, again.input.value);
      if (trouble.textContent) return;
      ok.disabled = true;
      const problem = await invoke<boolean>(words.command, { password: password.input.value })
        .then((right) => (right ? "" : "That is not the password."), String);
      if (!box.isConnected) return;
      if (!problem) return done(true);
      ok.disabled = false;
      trouble.textContent = problem;
      password.input.select();
    };
    backdrop.append(box);
    document.body.append(backdrop);
    window.addEventListener("keydown", onKey, true);
    password.input.focus();
  });
}
