import { around, changedBox, inPage } from "./changed.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

/** A 6 x 4 picture, white but for these pixels. */
const picture = (...dark: [number, number][]) => {
  const data = new Uint8ClampedArray(6 * 4 * 4).fill(255);
  for (const [x, y] of dark) data[(y * 6 + x) * 4 + 1] = 254;
  return { width: 6, height: 4, data };
};

Deno.test("finds the box around what changed", () => {
  same(changedBox(picture(), picture()), undefined);
  same(changedBox(picture(), picture([2, 1])), { x: 2, y: 1, width: 1, height: 1 });
  same(changedBox(picture([5, 3]), picture([1, 0])), { x: 1, y: 0, width: 5, height: 4 });
});

Deno.test("the part of the page has room around it, whole pixels on every screen, and stays inside", () => {
  const small = { width: 100, height: 50 }, page = { width: 401, height: 200 };
  same(inPage({ x: 10, y: 10, width: 2, height: 1 }, small, page), { x: 32, y: 32, width: 28, height: 20 });
  same(inPage({ x: 0, y: 0, width: 100, height: 50 }, small, page), { x: 0, y: 0, width: 401, height: 200 });
});

Deno.test("two parts become one around both", () => {
  const a = { x: 10, y: 10, width: 5, height: 5 };
  same(around(undefined, a), a);
  same(around(a, { x: 0, y: 12, width: 4, height: 10 }), { x: 0, y: 10, width: 15, height: 12 });
});
