// In-app replacements for the dialog plugin's `ask` and `message`. On Linux the plugin shells out to
// zenity or kdialog, and without one of them it answers "cancel" and shows nothing, so a confirmation
// such as Move to Trash did nothing at all.

type Options = {
  title?: string;
  kind?: "info" | "warning" | "error";
  okLabel?: string;
  cancelLabel?: string;
  /** The main button is red: it deletes something. */
  danger?: boolean;
};
type Buttons = { yes: string; no?: string; cancel?: string };

const show = async (text: string, options: Options, cancel: boolean) =>
  (await choose(
    text,
    options,
    [
      ...(cancel ? [options.cancelLabel ?? "Cancel"] : []),
      options.okLabel ?? "OK",
    ],
    options.cancelLabel ?? "Cancel",
  )) === (options.okLabel ?? "OK");

/** Shows the labels as buttons, the last one primary; resolves to the pressed label, or `dismissed` on Escape. */
export function choose(
  text: string,
  options: Options,
  labels: string[],
  dismissed: string,
): Promise<string> {
  return new Promise((resolve) => {
    const previous = document.activeElement as HTMLElement | null;
    const backdrop = document.createElement("div");
    backdrop.className = "app-dialog-backdrop";
    const box = document.createElement("div");
    box.className = `app-dialog ${options.kind ?? "info"}`;
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    const title = document.createElement("div");
    title.className = "app-dialog-title";
    title.textContent = options.title ?? "Brisa";
    const body = document.createElement("div");
    body.className = "app-dialog-text";
    body.textContent = text;
    const buttons = document.createElement("div");
    buttons.className = "app-dialog-buttons";
    const done = (answer: string) => {
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      previous?.focus?.();
      resolve(answer);
    };
    const made = labels.map((label, i) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = i === labels.length - 1 ? options.danger ? "primary danger" : "primary" : "";
      b.onclick = () => done(label);
      buttons.append(b);
      return b;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done(dismissed);
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))
        done(labels[labels.length - 1]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    box.append(title, body, buttons);
    backdrop.append(box);
    document.body.append(backdrop);
    window.addEventListener("keydown", onKey, true);
    made[made.length - 1].focus();
  });
}

/** Asks a yes or no question; resolves true on the OK button. */
export const ask = (text: string, options: Options | string = {}) =>
  show(text, typeof options === "string" ? { title: options } : options, true);

/** Tells something; resolves when closed. With `buttons`, resolves to the label of the one pressed. */
export function message(
  text: string,
  options: Options & { buttons: Buttons },
): Promise<string>;
export function message(
  text: string,
  options?: Options | string,
): Promise<void>;
export async function message(
  text: string,
  options: (Options & { buttons?: Buttons }) | string = {},
): Promise<string | void> {
  const o = typeof options === "string" ? { title: options } : options;
  if (!o.buttons) {
    await show(text, o, false);
    return;
  }
  const { yes, no, cancel } = o.buttons;
  return choose(
    text,
    o,
    [cancel, no, yes].flatMap((l) => (l ? [l] : [])),
    cancel ?? yes,
  );
}
