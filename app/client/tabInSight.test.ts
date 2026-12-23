import { scrollToShow } from "./tabInSight";

const same = (a: unknown, b: unknown) => {
  if (a !== b) throw new Error(`${a} != ${b}`);
};
const bar = { left: 10, right: 110 };

Deno.test("a whole tab in sight does not move the bar", () => {
  same(scrollToShow(bar, { left: 10, right: 110 }), 0);
  same(scrollToShow(bar, { left: 40, right: 90 }), 0);
});

Deno.test("a tab cut at either side is brought in whole", () => {
  same(scrollToShow(bar, { left: 90, right: 150 }), 40);
  same(scrollToShow(bar, { left: -20, right: 30 }), -30);
});

Deno.test("a tab wider than the bar shows its start", () => {
  same(scrollToShow(bar, { left: 60, right: 260 }), 50);
});
