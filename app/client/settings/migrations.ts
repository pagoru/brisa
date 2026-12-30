/**
 * How the settings changed names over time. A settings file carries a `version`; without one it is
 * version 1. Reading resolves old names, and `migrate` rewrites a file to this Brisa's version.
 * How to add one: docs/settings-versions.md. No UI and no disk here.
 */
import { applyEdits, modify, parseTree, type Node, type ParseError } from "jsonc-parser";

/** Without `to`, the setting is gone. `value` turns the old value into the new one; `undefined` leaves the default. */
export type Move = { from: string; to?: string; value?: (old: unknown) => unknown };
export type Step = { version: number; moves: Move[] };

/** Oldest first. Never change a step that was merged; add the next one. */
export const STEPS: Step[] = [
  {
    version: 2,
    moves: [
      { from: "debug.previewWorker", to: "preview.worker" },
      { from: "preview.quality" },
      { from: "registry.cache" },
      { from: "registry.delay" },
      { from: "registry.trigger" },
    ],
  },
  { version: 3, moves: [{ from: "appearance.windowOpacity" }] },
];

const latest = (steps: Step[]) => steps[steps.length - 1].version;

/** The version of the settings files this Brisa writes. */
export const VERSION = latest(STEPS);

export const isVersion = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1;

/** Where an old name leads: its name of today, if it has one, and the version that retired it. */
type Retired = { to?: string; since: number; value: (old: unknown) => unknown };

/** `undefined` for a name that no step retired. */
export function retired(name: string, steps = STEPS): Retired | undefined {
  let found: Retired | undefined;
  for (const { version, moves } of steps) {
    const at = found ? found.to : name;
    const move = moves.find((m) => m.from === at);
    if (!move) continue;
    const before = found?.value ?? ((old: unknown) => old);
    const change = move.value ?? ((old: unknown) => old);
    found = { to: move.to, since: found?.since ?? version, value: (old) => change(before(old)) };
  }
  return found;
}

/**
 * Which of several entries for one setting counts, as an index into `names`. An old name in a file
 * that was already migrated past it was written later, by an older Brisa, so it wins. Otherwise the
 * newest name does. Of equal names the last one counts, as in any JSON.
 */
export function winner(names: string[], version: number, steps = STEPS) {
  const rank = (name: string) => {
    const since = retired(name, steps)?.since ?? Infinity;
    return since <= version ? [1, since] : [0, since];
  };
  let best = 0;
  names.forEach((name, i) => {
    const [late, since] = rank(name);
    const [bestLate, bestSince] = rank(names[best]);
    if (late > bestLate || (late === bestLate && since >= bestSince)) best = i;
  });
  return best;
}

type Entry = { name: string; key: Node; value: Node };

export const entriesOf = (object: Node | undefined): Entry[] =>
  (object?.type === "object" ? object.children ?? [] : []).flatMap(({ children: [key, value] = [] }) =>
    key && value ? [{ name: key.value as string, key, value }] : []);

/** The version an object of settings says it has. */
export function versionOf(entries: Entry[]) {
  const value = entries.filter((it) => it.name === "version").at(-1)?.value.value;
  return isVersion(value) ? value : 1;
}

function read(text: string) {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  return errors.length === 0 && tree?.type === "object" ? entriesOf(tree) : undefined;
}

export const plain = (node: Node): unknown =>
  node.type === "object"
    ? Object.fromEntries(entriesOf(node).map((it) => [it.name, plain(it.value)]))
    : node.type === "array" ? (node.children ?? []).map(plain) : node.value;

/** Removes the first entry called `name`, with its line if it has one of its own. Comments of other lines stay. */
function remove(text: string, name: string) {
  const entries = read(text)!;
  const at = entries.findIndex((it) => it.name === name);
  const { key, value } = entries[at];
  const start = text.lastIndexOf("\n", key.offset - 1) + 1;
  const end = value.offset + value.length;
  const rest = /^[ \t]*(,?)[ \t]*(\/\/[^\r\n]*)?(\r?\n)/.exec(text.slice(end));
  const last = at === entries.length - 1;
  const comma = at > 0 ? entries[at - 1].value.offset + entries[at - 1].value.length : -1;
  const alone = rest && !text.slice(start, key.offset).trim() && (last ? at === 0 || text[comma] === "," : rest[1]);
  if (!alone) return put(text, name, undefined);
  const cut = text.slice(0, start) + text.slice(end + rest[0].length);
  return last && at > 0 ? cut.slice(0, comma) + cut.slice(comma + 1) : cut;
}

/** Writes one top-level entry, or removes it with `undefined`. A new `version` goes to the top, below `$schema`. */
function put(text: string, name: string, value: unknown) {
  const formattingOptions = { insertSpaces: true, tabSize: 2, eol: text.includes("\r\n") ? "\r\n" : "\n" };
  const getInsertionIndex = name === "version" ? (names: string[]) => names.indexOf("$schema") + 1 : undefined;
  return applyEdits(text, modify(text, [name], value, { formattingOptions, getInsertionIndex }));
}

/**
 * The file at this Brisa's version, with its comments and order. A file of a newer version keeps
 * that version. Text that is not a JSON object comes back as it is.
 * `renamed` tells whether anything but the version changed.
 */
export function migrate(source: string, steps = STEPS): { text: string; renamed: boolean } {
  const first = source.trim() ? read(source) : undefined;
  if (!first) return { text: source, renamed: false };
  const version = versionOf(first);
  let text = source;
  // Each round removes one entry or one old name, so it ends.
  for (;;) {
    const entries = read(text)!;
    const old = entries.find((it) => retired(it.name, steps));
    if (!old) break;
    const { to } = retired(old.name, steps)!;
    if (to === undefined) {
      text = remove(text, old.name);
      continue;
    }
    const rivals = entries.filter((it) => it.name === to || retired(it.name, steps)?.to === to);
    const kept = winner(rivals.map((it) => it.name), version, steps);
    if (rivals.length > 1) {
      text = remove(text, rivals[kept === 0 ? 1 : 0].name);
      continue;
    }
    const before = plain(old.value);
    const after = retired(old.name, steps)!.value(before);
    if (after === undefined) {
      text = remove(text, old.name);
      continue;
    }
    // Renamed in place, so that it stays below its comment.
    if (JSON.stringify(after) !== JSON.stringify(before)) text = put(text, old.name, after);
    text = text.slice(0, old.key.offset) + JSON.stringify(to) + text.slice(old.key.offset + old.key.length);
  }
  const renamed = text !== source;
  if (version < latest(steps)) text = put(text, "version", latest(steps));
  return { text, renamed };
}
