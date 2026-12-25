/**
 * Keeps screenshots and size changes of a page apart. Chrome puts the page back to the size it had when a screenshot
 * started once it is taken, so a size set meanwhile is lost for good and the old picture is stretched over the card.
 */
export function shots<T, P = never>(take: () => Promise<T>, takePart?: (part: P) => Promise<T>) {
  let busy = 0;
  let waiting: (() => void) | undefined;
  const next = () => {
    const apply = waiting;
    waiting = undefined;
    apply?.();
  };
  /** One after the other: two at once can leave the page's pictures with the size of a part. */
  let last: Promise<unknown> = Promise.resolve();
  const apart = async (get: () => Promise<T>) => {
    if (waiting) throw new Error("The page is about to change size");
    busy++;
    const mine = last.then(get);
    last = mine.catch(() => {});
    try {
      return await mine;
    } finally {
      busy--;
      if (!busy) next();
    }
  };
  return {
    /** Takes a screenshot. Fails while a size change waits: a picture of the old size is of no use. */
    shoot: () => apart(take),
    shootPart: (part: P) => apart(() => takePart!(part)),
    /** Runs `apply` right away, or once no screenshot is being taken. Only the latest one runs. */
    resize(apply: () => void) {
      if (busy) waiting = apply;
      else apply();
    },
  };
}

type Size = { width: number; height: number };

/** Whether a picture has the shape of the canvas. Right after a size change Chrome can still send one of the old shape. */
export const sameShape = (picture: Size, canvas: Size) =>
  Math.abs(picture.width * canvas.height / picture.height - canvas.width) <= 2 + canvas.width * 0.01;
