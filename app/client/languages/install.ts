/** One-click installs for Settings > Languages. The downloads happen in app/core/src/language_install.rs. */
import { installLanguageProgram } from "../backend";
import { startTask } from "../background";
import { languages } from "./languages";

/** Sent when an install ends, so the language pages look for their programs again. */
export const INSTALLED = "brisa:languages";

/** Every program Brisa can download, for a language or for all of them. Without duplicates. */
export function installable(language?: string) {
  const all = languages.filter((it) => !language || it.id === language);
  return [...new Set(all.flatMap((it) => Object.entries(it.programs).filter(([, p]) => p.auto).map(([name]) => name)))];
}

/** Installs the programs one after the other as one background task. Returns the error text, or nothing. */
export async function installPrograms(names: string[], label = "Installing language tools"): Promise<string | undefined> {
  const task = startTask(label, { key: `languages:${names.join(",")}`, retry: () => void installPrograms(names, label) });
  const failed: string[] = [];
  for (const [index, name] of names.entries()) {
    task.update({ detail: name, done: index, total: names.length });
    try {
      await installLanguageProgram(name, (line) => task.update({ detail: line }));
    } catch (e) {
      failed.push(`${name}: ${e}`);
    }
  }
  window.dispatchEvent(new Event(INSTALLED));
  if (!failed.length) return void task.done();
  task.fail(failed.join("\n"));
  return failed.join("\n");
}
