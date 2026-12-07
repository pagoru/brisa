import { doubleShift } from "./doubleShift.ts";

/** Plays `+Shift@0 -Shift@50` (down, up, time) and counts the times it fired. */
function play(steps: string) {
  let fired = 0;
  const shift = doubleShift(() => fired++);
  for (const step of steps.split(" ")) {
    if (step === "click") {
      shift.reset();
      continue;
    }
    const [, way, key, time] = /^([+-])(.+)@(\d+)$/.exec(step)!;
    const e = { key, metaKey: false, ctrlKey: false, altKey: false, repeat: false, timeStamp: Number(time) };
    if (way === "+") shift.down(e);
    else shift.up(e);
  }
  return fired;
}

function check(steps: string, times: number) {
  const fired = play(steps);
  if (fired !== times) throw new Error(`${steps}: fired ${fired} times, not ${times}`);
}

Deno.test("two quick taps open it once", () => {
  check("+Shift@0 -Shift@60 +Shift@150 -Shift@210", 1);
  check("+Shift@0 -Shift@60 +Shift@150 -Shift@210 +Shift@300 -Shift@360", 1);
});

Deno.test("typing capitals does not", () => {
  check("+Shift@0 +A@30 -A@60 -Shift@90 +Shift@150 +B@180 -B@200 -Shift@220", 0);
  // A tap, then a capital right after.
  check("+Shift@0 -Shift@60 +Shift@120 +A@150 -Shift@170 -A@180", 0);
  // A capital, then a tap.
  check("+Shift@0 +A@30 -Shift@60 -A@70 +Shift@120 -Shift@160", 0);
  check("+Shift@0 -Shift@60 +a@90 -a@110 +Shift@150 -Shift@200", 0);
});

Deno.test("slow, held, clicked or combined taps do not", () => {
  check("+Shift@0 -Shift@60 +Shift@900 -Shift@950", 0);
  check("+Shift@0 -Shift@900 +Shift@950 -Shift@990", 0);
  check("+Shift@0 -Shift@60 click +Shift@150 -Shift@210", 0);
  check("+Meta@0 +Shift@10 -Shift@50 -Meta@60 +Shift@100 -Shift@140", 0);
  check("+Shift@0 +Shift@20 -Shift@50 -Shift@70", 0);
});

Deno.test("a slow first tap still starts a new pair", () => {
  check("+Shift@0 -Shift@60 +Shift@900 -Shift@950 +Shift@1000 -Shift@1050", 1);
});
