import { pointer } from "./pointer";

type PointerEvent = Parameters<Parameters<typeof pointer>[0]>[0];

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const move = (x: number): PointerEvent => ({ type: "mouseMoved", x, y: 0 });
const wheel = (deltaY: number): PointerEvent => ({ type: "mouseWheel", x: 0, y: 0, deltaX: 0, deltaY });

/** A page that answers when told to. */
function page() {
  const sent: PointerEvent[] = [];
  const answers: (() => void)[] = [];
  const it = pointer((event) => new Promise<void>((done) => {
    sent.push(event);
    answers.push(done);
  }));
  const answer = async () => {
    answers.shift()!();
    await new Promise((done) => setTimeout(done));
  };
  return { ...it, sent, answer };
}

Deno.test("moves wait for the answer, and only the newest is sent", async () => {
  const it = page();
  for (const x of [1, 2, 3, 4]) it.follow(move(x));
  same(it.sent.map((e) => e.x), [1]);
  await it.answer();
  same(it.sent.map((e) => e.x), [1, 4]);
  await it.answer();
  it.follow(move(5));
  same(it.sent.map((e) => e.x), [1, 4, 5]);
  await it.answer();
});

Deno.test("no scrolling is lost", async () => {
  const it = page();
  for (const by of [10, 20, 30]) it.follow(wheel(by));
  await it.answer();
  same(it.sent.map((e) => e.deltaY), [10, 50]);
  await it.answer();
});

Deno.test("a button comes after the moves before it, without waiting", async () => {
  const it = page();
  it.follow(move(1));
  it.follow(move(2));
  it.press({ type: "mousePressed", x: 2, y: 0 });
  same(it.sent.map((e) => e.type + e.x), ["mouseMoved1", "mouseMoved2", "mousePressed2"]);
  for (let i = 0; i < 3; i++) await it.answer();
});

Deno.test("a page that never answers does not stop the mouse", async () => {
  const it = page();
  it.follow(move(1));
  it.follow(move(2));
  await new Promise((done) => setTimeout(done, 600));
  same(it.sent.map((e) => e.x), [1, 2]);
  it.answer();
  await it.answer();
});
