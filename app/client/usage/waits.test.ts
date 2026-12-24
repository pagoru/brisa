import { added, type Entry, type Wait } from "./waits.ts";

const same = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
};
const entry = (name: string, startTime: number, duration: number): Entry => ({ name, startTime, duration });
const add = (waits: Wait[], ...entries: Entry[]) => added(waits, entries, 1000, () => "Project");

Deno.test("one key press is one wait, the longest of its events", () => {
  same(add([], entry("keydown", 0, 96), entry("keypress", 1, 96), entry("beforeinput", 40, 56)), [{ at: 1000, ms: 96, what: "Key in Project" }]);
  same(add([], entry("mousedown", 40, 56), entry("pointerdown", 0, 96)), [{ at: 1000, ms: 96, what: "Click in Project" }]);
});

Deno.test("short ones and moves of the pointer are none", () => {
  same(add([], entry("click", 0, 48), entry("pointerenter", 0, 300), entry("mouseover", 0, 300)), []);
});

Deno.test("the newest are first, and an hour is kept", () => {
  const first = add([], entry("click", 0, 100));
  same(add(first, entry("keydown", 5000, 64)).map((it) => it.at), [6000, 1000]);
  same(add(first, entry("keydown", 3_700_000, 64)).length, 1);
  same(add([], ...Array.from({ length: 80 }, (_, n) => entry("click", n * 1000, 64))).length, 50);
});
