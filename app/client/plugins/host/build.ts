/** Builds the Rust half of the user's own plugins when it is saved, and makes what runs it. */
import { ask } from "../../dialog";
import { startTask } from "../../background";
import { buildCore, prepareRust } from "./core";
import type { Item } from "./host";
import { write } from "./log";
import type { Running } from "./registry";
import { createRust } from "./rust";

const builds = new Map<string, { code: string; made: Promise<void> }>();
const NO_CARGO = "This plugin has a part in Rust, and Rust is not installed. Get it at https://rustup.rs, then start the plugin again";
const NO_TARGET = "Rust needs one more part to build plugins: rustup target add wasm32-wasip1";

async function build({ id, manifest }: Item) {
  const task = startTask(`Building ${manifest!.name}`);
  const began = performance.now();
  try {
    let answer = await buildCore(id);
    if (answer === "target" && (await ask("Rust needs one more part to build plugins, the target wasm32-wasip1. rustup downloads it once.", { title: "Add it now?", okLabel: "Add" }))) {
      await prepareRust();
      answer = await buildCore(id);
    }
    if (answer === "target") throw new Error(NO_TARGET);
    if (answer === "cargo") throw new Error(NO_CARGO);
    if ("wrong" in answer) throw new Error(answer.wrong);
    if (answer.ready) write(id, answer.ready);
    write(id, `The Rust half was built in ${((performance.now() - began) / 1000).toFixed(1)} seconds`);
  } finally {
    // What is wrong shows in Plugin Tools, beside the code.
    task.done();
  }
}

/** The built code for what is in the folder now. Projects and starts share it. */
function buildOnce(it: Item) {
  const code = JSON.stringify(Object.entries(it.files).filter(([path]) => path.startsWith("core/")));
  const known = builds.get(it.id);
  if (known?.code === code) return known.made;
  const made = build(it);
  builds.set(it.id, { code, made });
  // It is tried again when the plugin is started again.
  made.catch(() => builds.get(it.id)?.made === made && builds.delete(it.id));
  return made;
}

export async function rustOf(it: Item, running: Running, ready: Promise<void>) {
  if (it.own) await buildOnce(it).catch((error) => {
    throw new Error(error instanceof Error ? error.message : String(error));
  });
  return createRust(running, it.own, ready);
}
