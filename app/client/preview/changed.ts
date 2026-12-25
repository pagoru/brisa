/** Which part of the page changed, from two small pictures of it. Docs: docs/preview-frames.md. */

/** A place in the page, in CSS pixels. */
export type Part = { x: number; y: number; width: number; height: number };
type Picture = { width: number; height: number; data: ArrayLike<number> };

/** The smallest box around the pixels that differ, or undefined when none does. */
export function changedBox(before: Picture, after: Picture): Part | undefined {
  const { width, height } = after;
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (before.data[i] === after.data[i] && before.data[i + 1] === after.data[i + 1] && before.data[i + 2] === after.data[i + 2]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? undefined : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Edges on a multiple of this are whole pixels on screens of 1.25, 1.5 and 1.75 too. Between two, Chrome would blur the part. */
const STEP = 4;

/**
 * The box in the page's pixels, with room around it: a small picture mixes neighbors, so an edge may only show in
 * the pixel beside it. Never outside the page's `size`.
 */
export function inPage(box: Part, picture: { width: number; height: number }, size: { width: number; height: number }): Part {
  const [w, h] = [size.width / picture.width, size.height / picture.height];
  const down = (n: number) => Math.max(0, Math.floor(n / STEP) * STEP);
  const up = (n: number, most: number) => Math.min(most, Math.ceil(n / STEP) * STEP);
  const x = down((box.x - 2) * w), y = down((box.y - 2) * h);
  return {
    x,
    y,
    width: up((box.x + box.width + 2) * w, size.width) - x,
    height: up((box.y + box.height + 2) * h, size.height) - y,
  };
}

/** One box around both. */
export function around(a: Part | undefined, b: Part): Part {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
