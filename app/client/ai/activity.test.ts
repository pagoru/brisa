import { begin, clearSuggestions, duration, suggestions, summary, watchSuggestions } from "./activity.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("times each suggestion and averages the answered ones only", () => {
  clearSuggestions();
  let now = 0;
  let told = 0;
  const stop = watchSuggestions(() => told++);
  const ask = (ms: number) => {
    const one = begin("/p/a.ts", "m", () => now);
    now += ms;
    return one;
  };
  const first = ask(200);
  equal(suggestions()[0].outcome, "waiting");
  first.answered("a + b");
  first.used(true);
  ask(400).answered("");
  ask(9000).cancelled();
  ask(2000).failed("no");
  const last = ask(600);
  last.answered("c");
  last.used(false);
  equal(suggestions().map((s) => [s.outcome, s.ms]), [["ignored", 600], ["failed", 2000], ["cancelled", undefined], ["empty", 400], ["accepted", 200]]);
  equal(summary(suggestions()), { answered: 3, cancelled: 1, failed: 1, shown: 2, accepted: 1, average: 400, fastest: 200, slowest: 600 });
  equal(told, 12);
  stop();
  clearSuggestions();
  equal([suggestions(), summary([]).average], [[], undefined]);
});

Deno.test("only the last hundred are kept, and a late answer to an older one is harmless", () => {
  const old = begin("/p/a.ts", "m");
  for (let i = 0; i < 100; i++) begin("/p/a.ts", "m").answered("x");
  old.answered("late");
  equal([suggestions().length, suggestions().some((s) => s.text === "late")], [100, false]);
  clearSuggestions();
});

Deno.test("durations read well", () => equal([duration(undefined), duration(85), duration(1240)], ["–", "85 ms", "1.2 s"]));
